package brokerfeed

import "github.com/marketlens/backend/internal/marketfeed"

// Browser streaming goes through the shared marketfeed.Hub; Service is its
// HubSource (status, cached snapshot, symbol-set changes for the sidecar).

func (s *Service) RegisterTickSubscriber() *TickSubscriber {
	return s.hub.Register()
}

// StreamStatus is the first message of a browser stream.
func (s *Service) StreamStatus() TickStreamMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return TickStreamMessage{
		Type:      "status",
		Connected: s.connected,
		Source:    s.source,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

// StreamSnapshot holds cached quotes and sessions of newly subscribed symbols.
func (s *Service) StreamSnapshot(symbols []string) TickStreamMessage {
	snapshot := s.ticksCached(symbols)
	marketStatus := s.marketStatusesCached(symbols)
	return TickStreamMessage{
		Type:      "snapshot",
		Connected: snapshot.Connected,
		Source:    snapshot.Source,
		Symbols:   symbols,
		Ticks:     snapshot.Ticks,
		Sessions:  marketStatus.Sessions,
		UpdatedAt: snapshot.UpdatedAt,
		LastError: marketfeed.FirstNonEmpty(snapshot.LastError, marketStatus.LastError),
	}
}

// StreamSymbolsChanged updates the sidecar's on-demand stream set.
func (s *Service) StreamSymbolsChanged() {
	s.syncStreamSymbols()
}

func (s *Service) broadcastStreamStatus(message string) {
	s.mu.RLock()
	status := TickStreamMessage{
		Type:      "status",
		Connected: s.connected,
		Source:    s.source,
		UpdatedAt: s.updatedAt,
		LastError: marketfeed.FirstNonEmpty(message, s.lastErr),
	}
	s.mu.RUnlock()
	s.hub.Broadcast(status)
}

// broadcastUnknownMarketStatuses invalidates the browser's last known session
// state when the bridge disappears. The service cache is cleared at the same
// transition, so reconnecting cannot accidentally revive a stale open/closed
// observation before the bridge sends a fresh market_status message.
func (s *Service) broadcastUnknownMarketStatuses() {
	s.mu.RLock()
	source := marketfeed.FirstNonEmpty(s.marketStatusSource, s.cfg.MarketStatusSource)
	updatedAt := s.updatedAt
	lastErr := s.lastErr
	s.mu.RUnlock()

	s.hub.Each(func(subscriber *TickSubscriber) {
		symbols := subscriber.Symbols()
		if len(symbols) == 0 {
			return
		}
		sessions := make([]MarketStatus, 0, len(symbols))
		for _, symbol := range symbols {
			status := unknownMarketStatus(symbol, "bridge_disconnected")
			status.Source = source
			sessions = append(sessions, status)
		}
		subscriber.Enqueue(TickStreamMessage{
			Type:      "market_status",
			Connected: false,
			Source:    source,
			Sessions:  sessions,
			UpdatedAt: updatedAt,
			LastError: lastErr,
		})
	})
}
