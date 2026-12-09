package replay

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/marketlens/backend/internal/db/gen"
)

type activeStateRow struct{ active bool }

func (r activeStateRow) Scan(dest ...any) error {
	*(dest[0].(*bool)) = r.active
	return nil
}

type activeStateDB struct {
	active     bool
	rowQueries int
	otherCalls int
}

func (db *activeStateDB) QueryRow(context.Context, string, ...any) pgx.Row {
	db.rowQueries++
	return activeStateRow{active: db.active}
}

func (db *activeStateDB) Query(context.Context, string, ...any) (pgx.Rows, error) {
	db.otherCalls++
	return nil, nil
}

func (db *activeStateDB) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	db.otherCalls++
	return pgconn.CommandTag{}, nil
}

func tradingBar(open, high, low, close float64) gen.ReplayDatasetBar {
	return gen.ReplayDatasetBar{Seq: 7, OpenTime: timestamp(time.Unix(1_700_000_000, 0)),
		Open: numeric(open), High: numeric(high), Low: numeric(low), Close: numeric(close)}
}

func TestReplayLimitAndStopGapRules(t *testing.T) {
	limit := 100.0
	price, ok := triggerPrice(ledgerOrder{Side: "buy", Type: "limit", Limit: &limit}, tradingBar(98, 101, 97, 100))
	if !ok || price != 98 {
		t.Fatalf("buy limit gap should fill at executable open: price=%v ok=%v", price, ok)
	}
	stop := 105.0
	price, ok = triggerPrice(ledgerOrder{Side: "buy", Type: "stop", Stop: &stop}, tradingBar(107, 109, 106, 108))
	if !ok || price != 107 {
		t.Fatalf("buy stop gap should fill at executable open: price=%v ok=%v", price, ok)
	}
}

func TestReplayConservativePathOrdersBracketHits(t *testing.T) {
	sl, tp := 95.0, 105.0
	long := ledgerPosition{ID: pgtype.UUID{Valid: true}, Net: 1, SL: &sl, TP: &tp}
	price, kind, ok := bracketPrice(long, tradingBar(100, 106, 94, 101))
	if !ok || kind != "stop_loss" || price != sl {
		t.Fatalf("bullish path must visit low before high: price=%v kind=%s ok=%v", price, kind, ok)
	}
	price, kind, ok = bracketPrice(long, tradingBar(100, 106, 94, 99))
	if !ok || kind != "take_profit" || price != tp {
		t.Fatalf("bearish path must visit high before low: price=%v kind=%s ok=%v", price, kind, ok)
	}
}

func TestReplayBracketMustBeOnCorrectSideOfEntry(t *testing.T) {
	longStop, longTarget := 99.0, 101.0
	if !validBracket("buy", 100, &longStop, &longTarget) {
		t.Fatal("valid long bracket rejected")
	}
	if validBracket("sell", 100, &longStop, &longTarget) {
		t.Fatal("invalid short bracket accepted")
	}
}

func TestReplayTradingInputDefaultsAndValidation(t *testing.T) {
	got, err := validateTradingInput(&TradingInput{Enabled: true})
	if err != nil || got.StartingEquity != 10000 || got.BaseCurrency != "USD" {
		t.Fatalf("defaults=%#v err=%v", got, err)
	}
	if _, err := validateTradingInput(&TradingInput{Enabled: true, StartingEquity: "invalid"}); err == nil {
		t.Fatal("expected invalid starting equity to fail")
	}
}

func TestReplayPerUnitCommissionIsAuditable(t *testing.T) {
	got, err := commissionFromModel([]byte(`{"kind":"per_unit","value":"0.25"}`), 4)
	if err != nil || got != 1 {
		t.Fatalf("commission=%v err=%v", got, err)
	}
}

func TestReplayBatchSkipsPerBarLedgerQueriesWithoutOrdersOrPositions(t *testing.T) {
	db := &activeStateDB{}
	ledger := &ledgerRuntime{db: db, sessionID: pgtype.UUID{Valid: true}}
	rows := make([]gen.ReplayDatasetBar, 150)
	track := &gen.ListReplayTracksForSessionForUpdateRow{ID: pgtype.UUID{Valid: true}}
	drafts, err := ledger.processRows(context.Background(), track, rows)
	if err != nil || len(drafts) != 0 {
		t.Fatalf("drafts=%#v err=%v", drafts, err)
	}
	if db.rowQueries != 1 || db.otherCalls != 0 {
		t.Fatalf("row queries=%d other calls=%d", db.rowQueries, db.otherCalls)
	}
}

func TestReplayReportDerivesMultipleClosedTradesFromFillLedger(t *testing.T) {
	state, closed, _ := applyReportFill(reportPositionState{}, "buy", 100, 1, 1)
	if closed {
		t.Fatal("entry must not count as a closed trade")
	}
	state, closed, pnl := applyReportFill(state, "sell", 110, 1, 1)
	if !closed || pnl != 8 {
		t.Fatalf("first close: state=%#v closed=%t pnl=%v", state, closed, pnl)
	}
	state, _, _ = applyReportFill(state, "sell", 105, 2, 0)
	_, closed, pnl = applyReportFill(state, "buy", 100, 2, 0)
	if !closed || pnl != 10 {
		t.Fatalf("second close: closed=%t pnl=%v", closed, pnl)
	}
}

type recordingLedgerDB struct {
	activeStateDB
	statements []string
}

func (db *recordingLedgerDB) Exec(_ context.Context, sql string, _ ...any) (pgconn.CommandTag, error) {
	db.statements = append(db.statements, sql)
	return pgconn.CommandTag{}, nil
}

func TestReplayTradingResetClearsPositionsAndEquityPoints(t *testing.T) {
	db := &recordingLedgerDB{}
	ledger := &ledgerRuntime{db: db, sessionID: pgtype.UUID{Valid: true}}
	drafts, err := ledger.reset(context.Background(), time.Unix(1_700_000_000, 0))
	if err != nil {
		t.Fatal(err)
	}
	if len(drafts) != 1 || drafts[0].typ != "trading.reset" {
		t.Fatalf("drafts=%#v", drafts)
	}
	for _, table := range []string{"replay_orders", "replay_positions", "replay_equity_points"} {
		if !slices.Contains(db.statements, "DELETE FROM "+table+" WHERE session_id=$1") {
			t.Fatalf("reset must delete %s; statements=%q", table, db.statements)
		}
	}
	if last := db.statements[len(db.statements)-1]; !strings.HasPrefix(last, "UPDATE replay_accounts SET balance=starting_equity") {
		t.Fatalf("account must return to its starting equity last; statements=%q", db.statements)
	}
}

func TestReplayRewindWithOpenOrdersRequiresTradingReset(t *testing.T) {
	now := time.Unix(1_700_003_600, 0).UTC()
	seek := func(resetTrading bool) ([]eventDraft, *recordingLedgerDB, error) {
		db := &recordingLedgerDB{activeStateDB: activeStateDB{active: true}}
		session := &gen.ReplaySession{SimulatedTime: timestamp(now)}
		payload := []byte(`{"time":"` + now.Add(-time.Hour).Format(time.RFC3339) + `","resetTrading":` + strconv.FormatBool(resetTrading) + `}`)
		drafts, _, err := applySynchronizedSeek(context.Background(), nil, session, nil,
			CommandInput{Type: "seek", Payload: payload}, &ledgerRuntime{db: db, sessionID: pgtype.UUID{Valid: true}})
		return drafts, db, err
	}
	if _, db, err := seek(false); !errors.Is(err, ErrRewindRequiresFork) || len(db.statements) != 0 {
		t.Fatalf("rewind without confirmation: err=%v statements=%q", err, db.statements)
	}
	drafts, db, err := seek(true)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(db.statements, "DELETE FROM replay_positions WHERE session_id=$1") ||
		len(drafts) == 0 || drafts[0].typ != "trading.reset" {
		t.Fatalf("confirmed rewind must reset the ledger: drafts=%#v statements=%q", drafts, db.statements)
	}
}
