package alerts

import (
	"context"
	"time"
)

// MaxArmedAlertsWatched bounds one watcher snapshot. The 60 s evaluator
// schedule still covers any alert beyond it.
const MaxArmedAlertsWatched = 5000

// ArmedAlert is the minimal snapshot the trigger watcher needs to notice that
// market data satisfies an alert. It never commits a trigger: the evaluator
// does, through the canonical Trigger path.
type ArmedAlert struct {
	ID          string
	Symbol      string
	Condition   string
	Target      *TechnicalAlertTarget
	Recurring   bool
	TriggeredAt *time.Time
}

// ListArmed returns every enabled, active alert across users, newest first.
func (r *Repo) ListArmed(ctx context.Context) ([]ArmedAlert, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id::text, symbol, condition::text, price, technical_target, recurring, triggered_at
FROM alerts
WHERE enabled AND status = 'active'
ORDER BY updated_at DESC
LIMIT $1`, MaxArmedAlertsWatched)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]ArmedAlert, 0)
	for rows.Next() {
		var item ArmedAlert
		var price float64
		if err := rows.Scan(
			&item.ID,
			&item.Symbol,
			&item.Condition,
			&price,
			&item.Target,
			&item.Recurring,
			&item.TriggeredAt,
		); err != nil {
			return nil, err
		}
		if item.Target == nil {
			item.Target = fixedTechnicalTarget(price)
		} else if validateTechnicalTarget(item.Target) != nil {
			continue
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

// ArmedAlertMet reports whether the observation (and the one before it, for
// crossing conditions) satisfies the alert, using the same evaluator that
// validates canonical triggers.
func ArmedAlertMet(
	alert ArmedAlert,
	previous *TechnicalEvidencePoint,
	current TechnicalEvidencePoint,
) bool {
	if alert.Target == nil {
		return false
	}
	evaluated := evaluateTechnicalAlert(alert.Condition, alert.Target, previous, current)
	return evaluated.Active && evaluated.Triggered
}
