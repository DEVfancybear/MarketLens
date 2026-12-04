package alertworker

import (
	"context"
	"math"
	"strings"
	"time"

	"github.com/marketlens/backend/internal/alerts"
	"github.com/marketlens/backend/internal/mt5stream"
	"github.com/rs/zerolog/log"
)

// TickSource is the in-process MT5 stream (mt5stream.Service).
type TickSource interface {
	TicksSince(symbols []string, sinceMS int64) mt5stream.TickSnapshot
}

// ArmedSource lists enabled active alerts across users (alerts.Repo).
type ArmedSource interface {
	ListArmed(ctx context.Context) ([]alerts.ArmedAlert, error)
}

// Kicker starts an evaluator run (Scheduler.Kick).
type Kicker interface {
	Kick()
}

type WatcherConfig struct {
	// PollInterval is how often new MT5 ticks are checked against armed alerts.
	PollInterval time.Duration
	// RefreshInterval is how often the armed-alert snapshot is reloaded.
	RefreshInterval time.Duration
	// Cooldown limits kicks per alert while its condition stays satisfied (for
	// example an alert no device can deliver). The evaluator schedule still
	// runs at its own interval.
	Cooldown time.Duration
	// RecurringRearm mirrors alerts.RecurringRearmWindow.
	RecurringRearm time.Duration
}

// Watcher makes closed-browser alerts near-instant. The evaluator schedule
// alone notices a crossing up to one interval (60 s) late; the watcher checks
// every MT5 tick the API already receives and kicks the evaluator as soon as
// an armed alert is satisfied. It never commits a trigger itself.
type Watcher struct {
	cfg    WatcherConfig
	ticks  TickSource
	armed  ArmedSource
	kicker Kicker
	now    func() time.Time

	alertsBySymbol map[string][]alerts.ArmedAlert
	loadedAt       time.Time
	cursorMS       int64
	previous       map[string]alerts.TechnicalEvidencePoint
	kickedAt       map[string]time.Time
}

func NewWatcher(cfg WatcherConfig, ticks TickSource, armed ArmedSource, kicker Kicker) *Watcher {
	if cfg.PollInterval <= 0 {
		cfg.PollInterval = 500 * time.Millisecond
	}
	if cfg.RefreshInterval <= 0 {
		cfg.RefreshInterval = 5 * time.Second
	}
	if cfg.Cooldown <= 0 {
		cfg.Cooldown = time.Minute
	}
	if cfg.RecurringRearm <= 0 {
		cfg.RecurringRearm = alerts.RecurringRearmWindow
	}
	return &Watcher{
		cfg:      cfg,
		ticks:    ticks,
		armed:    armed,
		kicker:   kicker,
		now:      time.Now,
		previous: make(map[string]alerts.TechnicalEvidencePoint),
		kickedAt: make(map[string]time.Time),
	}
}

func (w *Watcher) Start(ctx context.Context) {
	if w == nil || w.ticks == nil || w.armed == nil || w.kicker == nil {
		return
	}
	go func() {
		log.Info().Dur("poll", w.cfg.PollInterval).Msg("alert trigger watcher started")
		ticker := time.NewTicker(w.cfg.PollInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := w.Poll(ctx); err != nil && ctx.Err() == nil {
					log.Warn().Err(err).Msg("alert trigger watcher poll failed")
				}
			}
		}
	}()
}

// Poll checks the ticks received since the previous poll. It kicks the
// evaluator at most once per call.
func (w *Watcher) Poll(ctx context.Context) error {
	now := w.now()
	if w.alertsBySymbol == nil || now.Sub(w.loadedAt) >= w.cfg.RefreshInterval {
		items, err := w.armed.ListArmed(ctx)
		if err != nil {
			return err
		}
		w.alertsBySymbol = groupBySymbol(items)
		w.loadedAt = now
		w.pruneKicks(items, now)
	}
	if len(w.alertsBySymbol) == 0 {
		w.cursorMS = now.UnixMilli()
		return nil
	}
	if w.cursorMS == 0 {
		// Start from the present: ticks before the watcher existed were the
		// scheduled evaluator's job.
		w.cursorMS = now.Add(-w.cfg.PollInterval).UnixMilli()
	}
	since := w.cursorMS
	shouldKick := false
	for symbol, armed := range w.alertsBySymbol {
		snapshot := w.ticks.TicksSince([]string{armed[0].Symbol}, since)
		for _, tick := range snapshot.Ticks {
			if cursor := tickCursor(tick); cursor > w.cursorMS {
				w.cursorMS = cursor
			}
			current, ok := tickEvidence(tick)
			if !ok {
				continue
			}
			var previous *alerts.TechnicalEvidencePoint
			if point, found := w.previous[symbol]; found {
				previous = &point
			}
			for _, alert := range armed {
				if w.blocked(alert, now, current) {
					continue
				}
				if alerts.ArmedAlertMet(alert, previous, current) {
					w.kickedAt[alert.ID] = now
					shouldKick = true
				}
			}
			w.previous[symbol] = current
		}
	}
	if shouldKick {
		w.kicker.Kick()
	}
	return nil
}

func (w *Watcher) blocked(
	alert alerts.ArmedAlert,
	now time.Time,
	tick alerts.TechnicalEvidencePoint,
) bool {
	if kicked, ok := w.kickedAt[alert.ID]; ok && now.Sub(kicked) < w.cfg.Cooldown {
		return true
	}
	if alert.Recurring && alert.TriggeredAt != nil {
		age := now.Sub(*alert.TriggeredAt)
		if age < w.cfg.RecurringRearm && age > -w.cfg.RecurringRearm {
			return true
		}
		// Repo.Trigger re-arms by market time (the event's triggered_at). A tick
		// still inside that window would only return alreadyTriggered and spend
		// this alert's cooldown, delaying the real next event by a minute.
		marketTime := time.UnixMilli(int64(math.Round(tick.Timestamp * 1000)))
		if marketTime.Sub(*alert.TriggeredAt) < w.cfg.RecurringRearm {
			return true
		}
	}
	return false
}

func (w *Watcher) pruneKicks(items []alerts.ArmedAlert, now time.Time) {
	live := make(map[string]struct{}, len(items))
	for _, item := range items {
		live[item.ID] = struct{}{}
	}
	for id, kicked := range w.kickedAt {
		if _, ok := live[id]; !ok || now.Sub(kicked) >= w.cfg.Cooldown {
			delete(w.kickedAt, id)
		}
	}
	for symbol := range w.previous {
		if _, ok := w.alertsBySymbol[symbol]; !ok {
			delete(w.previous, symbol)
		}
	}
}

func groupBySymbol(items []alerts.ArmedAlert) map[string][]alerts.ArmedAlert {
	grouped := make(map[string][]alerts.ArmedAlert)
	for _, item := range items {
		key := strings.ToUpper(strings.TrimSpace(item.Symbol))
		if key == "" {
			continue
		}
		grouped[key] = append(grouped[key], item)
	}
	return grouped
}

func tickCursor(tick mt5stream.Tick) int64 {
	if tick.ReceivedAt > 0 {
		return tick.ReceivedAt
	}
	if tick.TimeMSC > 0 {
		return tick.TimeMSC
	}
	return tick.Timestamp * 1000
}

// tickEvidence uses Bid like the chart and the alert evaluators
// (frontend mt5ChartPrice), with broker market time in seconds.
func tickEvidence(tick mt5stream.Tick) (alerts.TechnicalEvidencePoint, bool) {
	price := tick.Bid
	if !(price > 0) {
		price = tick.Ask
	}
	if !(price > 0) {
		return alerts.TechnicalEvidencePoint{}, false
	}
	var seconds float64
	switch {
	case tick.TimeMSC > 0:
		seconds = float64(tick.TimeMSC) / 1000
	case tick.Timestamp > 0:
		seconds = float64(tick.Timestamp)
	default:
		return alerts.TechnicalEvidencePoint{}, false
	}
	return alerts.TechnicalEvidencePoint{Price: price, Timestamp: seconds}, true
}
