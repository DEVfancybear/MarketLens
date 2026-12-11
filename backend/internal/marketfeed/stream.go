package marketfeed

import (
	"sort"
	"sync"
	"time"
)

const tickStreamBuffer = 1024

// TickStreamMessage is the browser-facing WebSocket envelope of every feed's
// /stream endpoint: status, snapshot (cached quotes on subscribe), tick (live)
// and market_status.
type TickStreamMessage struct {
	Type      string         `json:"type"`
	Connected bool           `json:"connected,omitempty"`
	Source    string         `json:"source,omitempty"`
	Symbols   []string       `json:"symbols,omitempty"`
	Ticks     []Tick         `json:"ticks,omitempty"`
	Tick      *Tick          `json:"tick,omitempty"`
	Sessions  []MarketStatus `json:"sessions,omitempty"`
	UpdatedAt time.Time      `json:"updatedAt,omitempty"`
	LastError string         `json:"lastError,omitempty"`
}

// HubSource is the feed behind a Hub. The hub never calls it while holding
// its own lock, so the feed may read the hub (Symbols) under its own lock.
type HubSource interface {
	// StreamStatus is the first message a new browser client receives.
	StreamStatus() TickStreamMessage
	// StreamSnapshot holds the cached quotes (and sessions) of symbols a
	// client just subscribed to.
	StreamSnapshot(symbols []string) TickStreamMessage
	// StreamSymbolsChanged runs after any client's symbol set changed, so the
	// feed can (un)subscribe upstream. Hub.Symbols is the new union.
	StreamSymbolsChanged()
}

// Hub fans one feed's ticks out to browser WebSocket clients. Each client owns
// its symbol filter and a bounded queue, so a slow tab never blocks the feed's
// upstream reader.
type Hub struct {
	source HubSource
	name   string

	mu          sync.RWMutex
	subscribers map[uint64]*Subscriber
	next        uint64
}

// NewHub creates a hub; name is the feed's source name ("mt5", "binance").
func NewHub(name string, source HubSource) *Hub {
	return &Hub{source: source, name: name, subscribers: make(map[uint64]*Subscriber)}
}

// Register adds a browser client and queues the feed's status for it.
func (h *Hub) Register() *Subscriber {
	h.mu.Lock()
	h.next++
	subscriber := &Subscriber{
		id:      h.next,
		hub:     h,
		symbols: make(map[string]struct{}),
		send:    make(chan TickStreamMessage, tickStreamBuffer),
		done:    make(chan struct{}),
	}
	h.subscribers[subscriber.id] = subscriber
	h.mu.Unlock()

	subscriber.Enqueue(h.source.StreamStatus())
	return subscriber
}

func (h *Hub) unregister(id uint64) {
	h.mu.Lock()
	delete(h.subscribers, id)
	h.mu.Unlock()
}

func (h *Hub) snapshotSubscribers() []*Subscriber {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make([]*Subscriber, 0, len(h.subscribers))
	for _, subscriber := range h.subscribers {
		out = append(out, subscriber)
	}
	return out
}

// Symbols is the sorted union of every client's symbols.
func (h *Hub) Symbols() []string {
	union := make(map[string]struct{})
	for _, subscriber := range h.snapshotSubscribers() {
		for _, symbol := range subscriber.Symbols() {
			union[symbol] = struct{}{}
		}
	}
	out := make([]string, 0, len(union))
	for symbol := range union {
		out = append(out, symbol)
	}
	sort.Strings(out)
	return out
}

// Publish sends a message to the clients subscribed to symbol.
func (h *Hub) Publish(symbol string, message TickStreamMessage) {
	for _, subscriber := range h.snapshotSubscribers() {
		if subscriber.Matches(symbol) {
			subscriber.Enqueue(message)
		}
	}
}

// Broadcast sends a message to every client.
func (h *Hub) Broadcast(message TickStreamMessage) {
	for _, subscriber := range h.snapshotSubscribers() {
		subscriber.Enqueue(message)
	}
}

// Each runs fn for every client, outside the hub lock.
func (h *Hub) Each(fn func(*Subscriber)) {
	for _, subscriber := range h.snapshotSubscribers() {
		fn(subscriber)
	}
}

// Subscriber is one browser WebSocket client of a Hub.
type Subscriber struct {
	id  uint64
	hub *Hub

	mu      sync.RWMutex
	symbols map[string]struct{}

	send chan TickStreamMessage
	done chan struct{}
	once sync.Once
}

func (s *Subscriber) Messages() <-chan TickStreamMessage { return s.send }

func (s *Subscriber) Done() <-chan struct{} { return s.done }

// Close removes the client; its symbols leave the upstream set.
func (s *Subscriber) Close() {
	s.once.Do(func() {
		s.hub.unregister(s.id)
		close(s.done)
		s.hub.source.StreamSymbolsChanged()
	})
}

// Subscribe adds symbols and queues their cached quotes.
func (s *Subscriber) Subscribe(symbols []string) {
	normalized := NormalizeSymbols(symbols)
	if len(normalized) == 0 {
		return
	}
	s.mu.Lock()
	for _, symbol := range normalized {
		s.symbols[symbol] = struct{}{}
	}
	s.mu.Unlock()
	s.hub.source.StreamSymbolsChanged()
	s.Enqueue(s.hub.source.StreamSnapshot(normalized))
}

// Unsubscribe removes symbols.
func (s *Subscriber) Unsubscribe(symbols []string) {
	normalized := NormalizeSymbols(symbols)
	if len(normalized) == 0 {
		return
	}
	s.mu.Lock()
	for _, symbol := range normalized {
		delete(s.symbols, symbol)
	}
	s.mu.Unlock()
	s.hub.source.StreamSymbolsChanged()
}

// SetSymbols replaces the client's symbols (sent on every reconnect).
func (s *Subscriber) SetSymbols(symbols []string) {
	normalized := NormalizeSymbols(symbols)
	s.mu.Lock()
	s.symbols = make(map[string]struct{}, len(normalized))
	for _, symbol := range normalized {
		s.symbols[symbol] = struct{}{}
	}
	s.mu.Unlock()
	s.hub.source.StreamSymbolsChanged()

	if len(normalized) == 0 {
		s.Enqueue(TickStreamMessage{
			Type:    "snapshot",
			Source:  s.hub.name,
			Symbols: []string{},
			Ticks:   []Tick{},
		})
		return
	}
	s.Enqueue(s.hub.source.StreamSnapshot(normalized))
}

// Matches reports whether the client subscribed to symbol.
func (s *Subscriber) Matches(symbol string) bool {
	s.mu.RLock()
	_, ok := s.symbols[symbol]
	s.mu.RUnlock()
	return ok
}

// Symbols returns the client's symbols, sorted.
func (s *Subscriber) Symbols() []string {
	s.mu.RLock()
	symbols := make([]string, 0, len(s.symbols))
	for symbol := range s.symbols {
		symbols = append(symbols, symbol)
	}
	s.mu.RUnlock()
	sort.Strings(symbols)
	return symbols
}

// Enqueue queues a message; when the queue is full the oldest message is
// dropped so the newest quote keeps flowing to a momentarily slow tab.
func (s *Subscriber) Enqueue(message TickStreamMessage) {
	select {
	case <-s.done:
		return
	default:
	}
	select {
	case s.send <- message:
		return
	default:
	}
	select {
	case <-s.send:
	default:
	}
	select {
	case s.send <- message:
	case <-s.done:
	default:
	}
}
