package watchlists

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Run against a migrated disposable/dev database. The dedicated variable
// prevents ordinary test runs from mutating DATABASE_URL accidentally.
func TestRepoIntegrationLayoutVersionRefusesStaleWrites(t *testing.T) {
	databaseURL := os.Getenv("WATCHLISTS_INTEGRATION_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("WATCHLISTS_INTEGRATION_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer pool.Close()

	email := fmt.Sprintf("watchlists-integration-%d@example.test", time.Now().UnixNano())
	var userID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email) VALUES ($1) RETURNING id`, email).Scan(&userID); err != nil {
		t.Fatalf("create test user: %v", err)
	}
	defer pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, userID)

	repo := NewRepo(pool)
	list, err := repo.Create(ctx, userID, "Main")
	if err != nil {
		t.Fatalf("create list: %v", err)
	}
	base := list.LayoutVersion

	withSection, err := repo.ReplaceLayout(ctx, userID, list.ID, WatchlistLayout{
		Symbols:     []string{"XAUUSDm", "BTCUSDT.P"},
		Sections:    []WatchlistSection{{Title: "FOREX MT5", Index: 0}},
		BaseVersion: &base,
	})
	if err != nil {
		t.Fatalf("layout on current version: %v", err)
	}
	if withSection.LayoutVersion != base+1 || len(withSection.Sections) != 1 {
		t.Fatalf("want version %d with one section, got %+v", base+1, withSection)
	}

	_, err = repo.ReplaceLayout(ctx, userID, list.ID, WatchlistLayout{
		Symbols:     []string{"BTCUSDT.P", "XAUUSDM"},
		Sections:    []WatchlistSection{},
		BaseVersion: &base,
	})
	var conflict *ConflictError
	if !errors.As(err, &conflict) {
		t.Fatalf("stale layout write: want ConflictError, got %v", err)
	}
	if conflict.Current.LayoutVersion != base+1 || len(conflict.Current.Sections) != 1 {
		t.Fatalf("conflict must carry the stored list, got %+v", conflict.Current)
	}

	added, err := repo.AddSymbol(ctx, userID, list.ID, "EURUSDm")
	if err != nil {
		t.Fatalf("add symbol: %v", err)
	}
	if added.LayoutVersion != base+2 {
		t.Fatalf("add symbol must bump the version: got %d, want %d", added.LayoutVersion, base+2)
	}
	again, err := repo.AddSymbol(ctx, userID, list.ID, "EURUSDm")
	if err != nil {
		t.Fatalf("add same symbol: %v", err)
	}
	if again.LayoutVersion != added.LayoutVersion {
		t.Fatalf("an add that changes nothing must keep the version: %d -> %d", added.LayoutVersion, again.LayoutVersion)
	}

	staleVersion := withSection.LayoutVersion
	name := "Old copy"
	_, err = repo.Update(ctx, userID, list.ID, WatchlistPatch{Name: &name, BaseVersion: &staleVersion})
	if !errors.As(err, &conflict) || conflict.Current.Name != "Main" {
		t.Fatalf("stale rename: want ConflictError with the stored name, got %v", err)
	}
	currentVersion := added.LayoutVersion
	sortKey, sortDir := "change", "desc"
	sorted, err := repo.Update(ctx, userID, list.ID, WatchlistPatch{SortKey: &sortKey, SortDir: &sortDir, BaseVersion: &currentVersion})
	if err != nil || sorted.SortKey != "change" || sorted.LayoutVersion != currentVersion+1 {
		t.Fatalf("sort on the current version must apply and bump: %+v, %v", sorted, err)
	}
	renamed := "Renamed"
	unversioned, err := repo.Update(ctx, userID, list.ID, WatchlistPatch{Name: &renamed})
	if err != nil || unversioned.Name != "Renamed" || unversioned.LayoutVersion != sorted.LayoutVersion {
		t.Fatalf("rename without baseVersion must apply without a bump: %+v, %v", unversioned, err)
	}
	added = unversioned

	lists, err := repo.List(ctx, userID)
	if err != nil || len(lists) != 1 || lists[0].LayoutVersion != added.LayoutVersion {
		t.Fatalf("list must report the layout version: %+v, %v", lists, err)
	}

	err = repo.Delete(ctx, userID, list.ID, &staleVersion)
	if !errors.As(err, &conflict) || conflict.Current.ID != list.ID {
		t.Fatalf("stale delete: want ConflictError with the stored list, got %v", err)
	}
	finalVersion := added.LayoutVersion
	if err := repo.Delete(ctx, userID, list.ID, &finalVersion); err != nil {
		t.Fatalf("delete on the current version: %v", err)
	}
	if err := repo.Delete(ctx, userID, list.ID, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted list: want ErrNotFound, got %v", err)
	}
}
