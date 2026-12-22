package layouts

import (
	"encoding/json"
	"errors"
	"time"
)

var (
	ErrNotFound   = errors.New("layouts: not found")
	ErrBadRequest = errors.New("layouts: bad request")
	// ErrConflict: the layout was saved again after the version the write was made from.
	ErrConflict = errors.New("layouts: saved elsewhere since this version")
)

// Layout stores a complete, opaque frontend chart workspace snapshot.
type Layout struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Symbol    string          `json:"symbol,omitempty"`
	Timeframe string          `json:"timeframe,omitempty"`
	State     json.RawMessage `json:"state"`
	IsDefault bool            `json:"isDefault"`
	CreatedAt time.Time       `json:"createdAt"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

type Write struct {
	Name      string          `json:"name"`
	Symbol    string          `json:"symbol,omitempty"`
	Timeframe string          `json:"timeframe,omitempty"`
	State     json.RawMessage `json:"state"`
	IsDefault bool            `json:"isDefault"`
	// BaseUpdatedAt is the version an update was made from. Without it (older
	// clients) the update replaces whatever is stored.
	BaseUpdatedAt *time.Time `json:"baseUpdatedAt,omitempty"`
}
