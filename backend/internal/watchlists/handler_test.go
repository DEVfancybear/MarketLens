package watchlists

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"

	"github.com/marketlens/backend/internal/auth"
)

// fakeStore is an in-memory Store keyed by user id.
type fakeStore struct {
	byUser   map[string][]Watchlist
	activeID map[string]string
	seq      int
}

func newFakeStore() *fakeStore {
	return &fakeStore{byUser: map[string][]Watchlist{}, activeID: map[string]string{}}
}

func (f *fakeStore) find(userID, id string) (int, bool) {
	for i, w := range f.byUser[userID] {
		if w.ID == id {
			return i, true
		}
	}
	return 0, false
}

func (f *fakeStore) List(_ context.Context, userID string) ([]Watchlist, error) {
	out := f.byUser[userID]
	if out == nil {
		out = []Watchlist{}
	}
	for i := range out {
		out[i].Active = f.activeID[userID] == out[i].ID || (f.activeID[userID] == "" && i == 0)
	}
	return out, nil
}

func (f *fakeStore) Create(_ context.Context, userID, name string) (Watchlist, error) {
	if strings.TrimSpace(name) == "" {
		return Watchlist{}, ErrBadRequest
	}
	f.seq++
	w := Watchlist{
		ID:       "wl-" + itoa(f.seq),
		Name:     name,
		Position: len(f.byUser[userID]),
		Symbols:  []string{},
		Sections: []WatchlistSection{},
		SortKey:  "symbol",
		SortDir:  "asc",

		LayoutVersion: 1,
	}
	f.byUser[userID] = append(f.byUser[userID], w)
	if f.activeID[userID] == "" {
		f.activeID[userID] = w.ID
		w.Active = true
	}
	return w, nil
}

func (f *fakeStore) Update(_ context.Context, userID, id string, patch WatchlistPatch) (Watchlist, error) {
	name, position, shared, sortKey, sortDir := patch.Name, patch.Position, patch.Shared, patch.SortKey, patch.SortDir
	i, ok := f.find(userID, id)
	if !ok {
		return Watchlist{}, ErrNotFound
	}
	if patch.BaseVersion != nil {
		if *patch.BaseVersion != f.byUser[userID][i].LayoutVersion {
			return Watchlist{}, &ConflictError{Current: f.byUser[userID][i]}
		}
		f.byUser[userID][i].LayoutVersion++
	}
	if name != nil {
		f.byUser[userID][i].Name = *name
	}
	if position != nil {
		f.byUser[userID][i].Position = *position
	}
	if shared != nil {
		f.byUser[userID][i].Shared = *shared
	}
	if sortKey != nil {
		f.byUser[userID][i].SortKey = *sortKey
	}
	if sortDir != nil {
		f.byUser[userID][i].SortDir = *sortDir
	}
	return f.byUser[userID][i], nil
}

func (f *fakeStore) Delete(_ context.Context, userID, id string, baseVersion *int64) error {
	i, ok := f.find(userID, id)
	if !ok {
		return ErrNotFound
	}
	if baseVersion != nil && *baseVersion != f.byUser[userID][i].LayoutVersion {
		return &ConflictError{Current: f.byUser[userID][i]}
	}
	f.byUser[userID] = append(f.byUser[userID][:i], f.byUser[userID][i+1:]...)
	if f.activeID[userID] == id {
		if len(f.byUser[userID]) > 0 {
			f.activeID[userID] = f.byUser[userID][0].ID
		} else {
			delete(f.activeID, userID)
		}
	}
	return nil
}

func (f *fakeStore) SetActive(_ context.Context, userID, id string) (Watchlist, error) {
	i, ok := f.find(userID, id)
	if !ok {
		return Watchlist{}, ErrNotFound
	}
	f.activeID[userID] = id
	f.byUser[userID][i].Active = true
	return f.byUser[userID][i], nil
}

func (f *fakeStore) ReplaceLayout(_ context.Context, userID, id string, layout WatchlistLayout) (Watchlist, error) {
	i, ok := f.find(userID, id)
	if !ok {
		return Watchlist{}, ErrNotFound
	}
	if layout.BaseVersion != nil && *layout.BaseVersion != f.byUser[userID][i].LayoutVersion {
		return Watchlist{}, &ConflictError{Current: f.byUser[userID][i]}
	}
	f.byUser[userID][i].LayoutVersion++
	symbols := normalizeSymbols(layout.Symbols)
	sections := normalizeSections(layout.Sections, len(symbols))
	for j := range sections {
		sections[j].ID = "sec-" + itoa(j+1)
	}
	f.byUser[userID][i].Symbols = symbols
	f.byUser[userID][i].Sections = sections
	if layout.SortKey != nil {
		f.byUser[userID][i].SortKey = *layout.SortKey
	}
	if layout.SortDir != nil {
		f.byUser[userID][i].SortDir = *layout.SortDir
	}
	return f.byUser[userID][i], nil
}

func (f *fakeStore) AddSymbol(_ context.Context, userID, id, symbol string) (Watchlist, error) {
	if strings.TrimSpace(symbol) == "" {
		return Watchlist{}, ErrBadRequest
	}
	i, ok := f.find(userID, id)
	if !ok {
		return Watchlist{}, ErrNotFound
	}
	for _, s := range f.byUser[userID][i].Symbols {
		if s == symbol {
			return f.byUser[userID][i], nil // idempotent
		}
	}
	f.byUser[userID][i].Symbols = append(f.byUser[userID][i].Symbols, symbol)
	return f.byUser[userID][i], nil
}

func (f *fakeStore) RemoveSymbol(_ context.Context, userID, id, symbol string) (Watchlist, error) {
	i, ok := f.find(userID, id)
	if !ok {
		return Watchlist{}, ErrNotFound
	}
	kept := f.byUser[userID][i].Symbols[:0]
	for _, s := range f.byUser[userID][i].Symbols {
		if s != symbol {
			kept = append(kept, s)
		}
	}
	f.byUser[userID][i].Symbols = kept
	return f.byUser[userID][i], nil
}

func itoa(n int) string { return string(rune('0' + n)) }

// A device whose copy is older than the stored layout gets 409 and the
// stored list; it must not write its stale symbols/sections over it.
func TestReplaceLayoutRefusesStaleBaseVersion(t *testing.T) {
	store := newFakeStore()
	app := newTestApp(store, "user-1")
	_, body := do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":"Main"}`)
	var created Watchlist
	json.Unmarshal([]byte(body), &created)
	if created.LayoutVersion != 1 {
		t.Fatalf("new list layoutVersion = %d, want 1", created.LayoutVersion)
	}
	path := "/api/v1/watchlists/" + created.ID + "/layout"

	// Device A adds a section on top of version 1.
	resp, body := do(t, app, http.MethodPut, path, `{"symbols":["XAUUSDM","BTCUSDT.P"],"sections":[{"title":"FOREX MT5","index":0}],"baseVersion":1}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("device A status=%d body=%s", resp.StatusCode, body)
	}
	var afterA Watchlist
	json.Unmarshal([]byte(body), &afterA)
	if afterA.LayoutVersion != 2 {
		t.Fatalf("layoutVersion after A = %d, want 2", afterA.LayoutVersion)
	}

	// Device B still holds version 1 (no sections) and moves a symbol.
	resp, body = do(t, app, http.MethodPut, path, `{"symbols":["BTCUSDT.P","XAUUSDM"],"sections":[],"baseVersion":1}`)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("stale device B status=%d body=%s, want 409", resp.StatusCode, body)
	}
	var conflict struct {
		Code    string `json:"code"`
		Details struct {
			Watchlist Watchlist `json:"watchlist"`
		} `json:"details"`
	}
	json.Unmarshal([]byte(body), &conflict)
	stored := conflict.Details.Watchlist
	if conflict.Code != "watchlist_layout_conflict" || stored.LayoutVersion != 2 || len(stored.Sections) != 1 || stored.Symbols[0] != "XAUUSDM" {
		t.Fatalf("409 must carry the stored list, got %s", body)
	}
	if got := store.byUser["user-1"][0]; len(got.Sections) != 1 || got.Symbols[0] != "XAUUSDM" {
		t.Fatalf("stale write changed the stored list: %+v", got)
	}

	// Without baseVersion (old clients) the write still goes through.
	resp, body = do(t, app, http.MethodPut, path, `{"symbols":["XAUUSDM"],"sections":[]}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("write without baseVersion status=%d body=%s", resp.StatusCode, body)
	}
}

// A list changed on another device since this client read it is not deleted:
// 409 with the stored list. The current version deletes; none deletes as before.
func TestDeleteRefusesStaleBaseVersion(t *testing.T) {
	store := newFakeStore()
	app := newTestApp(store, "user-1")
	_, body := do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":"Main"}`)
	var main Watchlist
	json.Unmarshal([]byte(body), &main)
	_, body = do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":"Scalp"}`)
	var scalp Watchlist
	json.Unmarshal([]byte(body), &scalp)

	// Another device adds a section to "Main" (version 1 -> 2).
	do(t, app, http.MethodPut, "/api/v1/watchlists/"+main.ID+"/layout", `{"symbols":["XAUUSDM"],"sections":[{"title":"FX","index":0}],"baseVersion":1}`)

	resp, body := do(t, app, http.MethodDelete, "/api/v1/watchlists/"+main.ID+"?baseVersion=1", "")
	if resp.StatusCode != http.StatusConflict || !strings.Contains(body, `"watchlist_layout_conflict"`) || !strings.Contains(body, `"FX"`) {
		t.Fatalf("stale delete status=%d body=%s, want 409 with the stored list", resp.StatusCode, body)
	}
	if _, ok := store.find("user-1", main.ID); !ok {
		t.Fatal("stale delete removed the list")
	}

	resp, body = do(t, app, http.MethodDelete, "/api/v1/watchlists/"+main.ID+"?baseVersion=x", "")
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("invalid baseVersion status=%d body=%s, want 400", resp.StatusCode, body)
	}

	resp, body = do(t, app, http.MethodDelete, "/api/v1/watchlists/"+main.ID+"?baseVersion=2", "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("current-version delete status=%d body=%s", resp.StatusCode, body)
	}
	resp, body = do(t, app, http.MethodDelete, "/api/v1/watchlists/"+scalp.ID, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("delete without baseVersion status=%d body=%s", resp.StatusCode, body)
	}
}

// Rename and sort from a device holding an older copy are refused too; a
// matching baseVersion applies and bumps the version, none keeps the old path.
func TestUpdateRefusesStaleBaseVersion(t *testing.T) {
	store := newFakeStore()
	app := newTestApp(store, "user-1")
	_, body := do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":"Main"}`)
	var created Watchlist
	json.Unmarshal([]byte(body), &created)
	path := "/api/v1/watchlists/" + created.ID

	// Device A sorts by change on top of version 1.
	resp, body := do(t, app, http.MethodPatch, path, `{"sortKey":"change","sortDir":"desc","baseVersion":1}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("device A sort status=%d body=%s", resp.StatusCode, body)
	}
	var sorted Watchlist
	json.Unmarshal([]byte(body), &sorted)
	if sorted.LayoutVersion != 2 || sorted.SortKey != "change" {
		t.Fatalf("sort must apply and bump the version, got %+v", sorted)
	}

	// Device B still holds version 1 and renames.
	resp, body = do(t, app, http.MethodPatch, path, `{"name":"Old copy","baseVersion":1}`)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("stale rename status=%d body=%s, want 409", resp.StatusCode, body)
	}
	var conflict struct {
		Code    string `json:"code"`
		Details struct {
			Watchlist Watchlist `json:"watchlist"`
		} `json:"details"`
	}
	json.Unmarshal([]byte(body), &conflict)
	if conflict.Code != "watchlist_layout_conflict" || conflict.Details.Watchlist.Name != "Main" || conflict.Details.Watchlist.LayoutVersion != 2 {
		t.Fatalf("409 must carry the stored list, got %s", body)
	}
	if got := store.byUser["user-1"][0]; got.Name != "Main" || got.LayoutVersion != 2 {
		t.Fatalf("stale rename changed the stored list: %+v", got)
	}

	// A layout write based on version 1 is refused too: the sort moved it on.
	resp, _ = do(t, app, http.MethodPut, path+"/layout", `{"symbols":[],"sections":[],"sortKey":"manual","baseVersion":1}`)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("stale layout after sort status=%d, want 409", resp.StatusCode)
	}

	// Without baseVersion (old clients): applied, version unchanged.
	resp, body = do(t, app, http.MethodPatch, path, `{"name":"Renamed"}`)
	if resp.StatusCode != http.StatusOK || !strings.Contains(body, `"layoutVersion":2`) {
		t.Fatalf("rename without baseVersion status=%d body=%s", resp.StatusCode, body)
	}
}

func newTestApp(store Store, asUser string) *fiber.App {
	app := fiber.New()
	mw := func(c fiber.Ctx) error {
		c.Locals(auth.LocalUserID, asUser)
		return c.Next()
	}
	NewHandler(store, mw).Register(app.Group("/api/v1"))
	return app
}

func do(t *testing.T, app *fiber.App, method, path, body string) (*http.Response, string) {
	t.Helper()
	var req *http.Request
	if body == "" {
		req = httptest.NewRequest(method, path, nil)
	} else {
		req = httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	buf, _ := io.ReadAll(resp.Body)
	return resp, string(buf)
}

func TestWatchlistCRUDFlow(t *testing.T) {
	store := newFakeStore()
	app := newTestApp(store, "user-1")

	// create
	resp, body := do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":"Crypto"}`)
	if resp.StatusCode != 201 {
		t.Fatalf("create status=%d body=%s", resp.StatusCode, body)
	}
	var created Watchlist
	json.Unmarshal([]byte(body), &created)
	if created.Name != "Crypto" || created.ID == "" {
		t.Fatalf("unexpected created: %s", body)
	}

	// add symbol
	resp, body = do(t, app, http.MethodPost, "/api/v1/watchlists/"+created.ID+"/symbols", `{"symbol":"BTCUSDT"}`)
	if resp.StatusCode != 200 {
		t.Fatalf("addSymbol status=%d body=%s", resp.StatusCode, body)
	}
	var withSym Watchlist
	json.Unmarshal([]byte(body), &withSym)
	if len(withSym.Symbols) != 1 || withSym.Symbols[0] != "BTCUSDT" {
		t.Fatalf("expected [BTCUSDT], got %v", withSym.Symbols)
	}

	// replace full layout
	resp, body = do(t, app, http.MethodPut, "/api/v1/watchlists/"+created.ID+"/layout", `{"symbols":["EURUSD","BTCUSDT"],"sections":[{"title":"SECTION 1","index":1}],"sortKey":"manual","sortDir":"asc"}`)
	if resp.StatusCode != 200 {
		t.Fatalf("replaceLayout status=%d body=%s", resp.StatusCode, body)
	}
	var layout Watchlist
	json.Unmarshal([]byte(body), &layout)
	if len(layout.Symbols) != 2 || layout.Symbols[0] != "EURUSD" || len(layout.Sections) != 1 || layout.Sections[0].Index != 1 || layout.SortKey != "manual" {
		t.Fatalf("unexpected layout: %+v", layout)
	}

	// set active
	resp, body = do(t, app, http.MethodPut, "/api/v1/watchlists/active", `{"id":"`+created.ID+`"}`)
	if resp.StatusCode != 200 || !strings.Contains(body, `"active":true`) {
		t.Fatalf("setActive status=%d body=%s", resp.StatusCode, body)
	}

	// list
	resp, body = do(t, app, http.MethodGet, "/api/v1/watchlists", "")
	if resp.StatusCode != 200 || !strings.Contains(body, "BTCUSDT") {
		t.Fatalf("list status=%d body=%s", resp.StatusCode, body)
	}

	// rename
	resp, _ = do(t, app, http.MethodPatch, "/api/v1/watchlists/"+created.ID, `{"name":"Majors"}`)
	if resp.StatusCode != 200 {
		t.Fatalf("rename status=%d", resp.StatusCode)
	}

	// persist sort preference
	resp, body = do(t, app, http.MethodPatch, "/api/v1/watchlists/"+created.ID, `{"sortKey":"price","sortDir":"desc"}`)
	if resp.StatusCode != 200 || !strings.Contains(body, `"sortKey":"price"`) || !strings.Contains(body, `"sortDir":"desc"`) {
		t.Fatalf("sort patch status=%d body=%s", resp.StatusCode, body)
	}

	// remove symbol
	resp, body = do(t, app, http.MethodDelete, "/api/v1/watchlists/"+created.ID+"/symbols/BTCUSDT", "")
	if resp.StatusCode != 200 {
		t.Fatalf("removeSymbol status=%d body=%s", resp.StatusCode, body)
	}

	// delete
	resp, _ = do(t, app, http.MethodDelete, "/api/v1/watchlists/"+created.ID, "")
	if resp.StatusCode != 200 {
		t.Fatalf("delete status=%d", resp.StatusCode)
	}
}

func TestWatchlistCrossUserIs404(t *testing.T) {
	store := newFakeStore()
	// user-1 owns a list
	appA := newTestApp(store, "user-1")
	_, body := do(t, appA, http.MethodPost, "/api/v1/watchlists", `{"name":"Mine"}`)
	var w Watchlist
	json.Unmarshal([]byte(body), &w)

	// user-2 cannot touch it
	appB := newTestApp(store, "user-2")
	resp, _ := do(t, appB, http.MethodPatch, "/api/v1/watchlists/"+w.ID, `{"name":"Hijack"}`)
	if resp.StatusCode != 404 {
		t.Fatalf("cross-user patch status=%d, want 404", resp.StatusCode)
	}
	resp, _ = do(t, appB, http.MethodDelete, "/api/v1/watchlists/"+w.ID, "")
	if resp.StatusCode != 404 {
		t.Fatalf("cross-user delete status=%d, want 404", resp.StatusCode)
	}
}

func TestWatchlistCreateRequiresName(t *testing.T) {
	app := newTestApp(newFakeStore(), "user-1")
	resp, _ := do(t, app, http.MethodPost, "/api/v1/watchlists", `{"name":""}`)
	if resp.StatusCode != 400 {
		t.Fatalf("empty name status=%d, want 400", resp.StatusCode)
	}
}
