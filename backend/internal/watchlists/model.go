package watchlists

import "errors"

var (
	// ErrNotFound is returned when a watchlist does not exist or belongs to
	// another user (cross-user access is a 404, never a 403, to avoid leaking
	// existence — API.md §Conventions).
	ErrNotFound = errors.New("watchlists: not found")
	// ErrBadRequest is returned for invalid input (empty name/symbol).
	ErrBadRequest = errors.New("watchlists: bad request")
)

// ConflictError is returned by ReplaceLayout, Update and Delete when the request names a
// baseVersion older than the stored layout: another device changed the list
// since this client read it. Current is the stored list, so the client can
// show it instead of writing its stale copy over it.
type ConflictError struct {
	Current Watchlist
}

func (e *ConflictError) Error() string {
	return "watchlists: layout changed on another device"
}

// WatchlistSection is a TradingView-style divider row anchored at a symbol
// insertion index. It lets the frontend restore grouped watchlist layout without
// browser localStorage.
type WatchlistSection struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Index int    `json:"index"`
}

// WatchlistLayout is the full mutable list body used by drag/drop, clear,
// add/remove symbol, and section actions. Sending the whole layout keeps every
// frontend gesture backed by one common backend write path.
type WatchlistLayout struct {
	Symbols  []string           `json:"symbols"`
	Sections []WatchlistSection `json:"sections"`
	SortKey  *string            `json:"sortKey,omitempty"`
	SortDir  *string            `json:"sortDir,omitempty"`
	// BaseVersion is the layoutVersion the client's copy was read at. When
	// set and older than the stored one the write is refused (409) instead of
	// overwriting newer symbols/sections. Omitted: last writer wins (old clients).
	BaseVersion *int64 `json:"baseVersion,omitempty"`
}

// WatchlistPatch is the PATCH body: rename, list order, sharing and sort.
type WatchlistPatch struct {
	Name     *string `json:"name"`
	Position *int    `json:"position"`
	Shared   *bool   `json:"shared"`
	SortKey  *string `json:"sortKey"`
	SortDir  *string `json:"sortDir"`
	// BaseVersion works as in WatchlistLayout: an older one is refused (409)
	// and nothing changes; a matching one applies the patch and bumps the
	// version. Omitted (older clients): applied without check or bump.
	BaseVersion *int64 `json:"baseVersion,omitempty"`
}

// Watchlist is a named list with ordered symbols and section dividers.
type Watchlist struct {
	ID       string             `json:"id"`
	Name     string             `json:"name"`
	Position int                `json:"position"`
	Symbols  []string           `json:"symbols"`
	Sections []WatchlistSection `json:"sections"`
	Shared   bool               `json:"shared"`
	Active   bool               `json:"active,omitempty"`
	SortKey  string             `json:"sortKey"`
	SortDir  string             `json:"sortDir"`
	// LayoutVersion is the list's version: it grows with every layout replace,
	// symbol add/remove and every PATCH that names a baseVersion (rename,
	// sort, sharing, order); see WatchlistLayout.BaseVersion.
	LayoutVersion int64 `json:"layoutVersion"`
}
