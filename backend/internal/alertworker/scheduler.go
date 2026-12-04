package alertworker

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/rs/zerolog/log"
)

type Config struct {
	Enabled  bool
	URL      string
	Secret   string
	Interval time.Duration
	Timeout  time.Duration
}

type Scheduler struct {
	cfg    Config
	client *http.Client
	kick   chan struct{}
}

func New(cfg Config) *Scheduler {
	if cfg.Interval <= 0 {
		cfg.Interval = time.Minute
	}
	if cfg.Timeout <= 0 {
		cfg.Timeout = 30 * time.Second
	}
	return &Scheduler{
		cfg:    cfg,
		client: &http.Client{Timeout: cfg.Timeout},
		kick:   make(chan struct{}, 1),
	}
}

// Enabled reports whether Start runs the evaluator loop.
func (s *Scheduler) Enabled() bool {
	return s != nil && s.cfg.Enabled && s.cfg.URL != ""
}

// Kick asks for an evaluator run as soon as the current one (if any) ends.
// Kicks coalesce: many calls during one run cause exactly one more run.
func (s *Scheduler) Kick() {
	if s == nil {
		return
	}
	select {
	case s.kick <- struct{}{}:
	default:
	}
}

func (s *Scheduler) Start(ctx context.Context) {
	if !s.Enabled() {
		return
	}
	go func() {
		log.Info().Str("url", s.cfg.URL).Dur("interval", s.cfg.Interval).Msg("backend alert evaluator scheduler started")
		s.runAndLog(ctx)
		ticker := time.NewTicker(s.cfg.Interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.runAndLog(ctx)
			case <-s.kick:
				s.runAndLog(ctx)
				// A kicked run already covered this period's market data.
				ticker.Reset(s.cfg.Interval)
			}
		}
	}()
}

func (s *Scheduler) runAndLog(ctx context.Context) {
	if err := s.RunOnce(ctx); err != nil && !errors.Is(err, context.Canceled) {
		log.Warn().Err(err).Msg("backend alert evaluator tick failed")
	}
}

func (s *Scheduler) RunOnce(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.URL, nil)
	if err != nil {
		return err
	}
	if s.cfg.Secret != "" {
		req.Header.Set("x-push-worker-secret", s.cfg.Secret)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("evaluator returned HTTP %d", resp.StatusCode)
	}
	return nil
}
