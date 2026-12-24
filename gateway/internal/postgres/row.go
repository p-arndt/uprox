package postgres

import (
	"math"
	"math/big"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

const (
	maxShort  = 200
	maxText   = 500
	maxDetail = 2000
	// maxUSD is the largest value numeric(18, 9) holds.
	maxUSD = domain.USD(1e18 - 1)
)

var requestLogColumns = []string{
	"id", "request_id", "created_at", "endpoint", "route", "team_id", "project_id", "token_id",
	"environment", "provider", "connection_id", "requested_model", "model", "status", "status_code",
	"cost_usd", "saved_usd", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens",
	"saved_input_tokens", "saved_output_tokens", "context_tier", "latency_ms", "first_byte_ms",
	"streamed", "translated", "ip", "detail",
}

// requestLogRow returns the values in the order of requestLogColumns. Client and
// provider data is bounded here, since one bad value would fail a whole batch.
func requestLogRow(e entry) []any {
	r := &e.rec
	var firstByte *int32
	if r.FirstByte > 0 {
		ms := milliseconds(r.FirstByte)
		firstByte = &ms
	}
	return []any{
		pgtype.UUID{Bytes: e.id, Valid: true},
		clean(r.RequestID, maxShort), r.CreatedAt, clean(string(r.Endpoint), maxShort), clean(r.Route, maxText),
		uuidValue(r.TeamID), uuidValue(r.ProjectID), uuidValue(r.TokenID),
		clean(r.Environment, maxShort), nullable(string(r.Provider), maxShort), uuidValue(r.ConnectionID),
		nullable(r.RequestedModel, maxText), nullable(r.Model, maxText),
		clean(string(r.Status), maxShort), int32(min(max(r.StatusCode, 0), 999)),
		numeric(r.Cost), numeric(r.Saved),
		count(r.Usage.Input), count(r.Usage.Output), count(r.Usage.CacheRead), count(r.Usage.CacheWrite),
		count(r.SavedInput), count(r.SavedOutput),
		nullable(string(r.ContextTier), maxShort), milliseconds(r.Latency), firstByte,
		r.Streamed, r.Translated, nullable(r.IP, maxShort), nullable(r.Detail, maxDetail),
	}
}

// clean makes s storable: Postgres rejects NUL and invalid UTF-8. The result is
// at most limit bytes and never ends inside a rune.
func clean(s string, limit int) string {
	// Cut before scanning, so that a huge value costs no more than a long one.
	if len(s) > limit+utf8.UTFMax {
		s = s[:limit+utf8.UTFMax]
	}
	s = strings.ReplaceAll(strings.ToValidUTF8(s, "?"), "\x00", "")
	if len(s) <= limit {
		return s
	}
	end := limit
	for end > 0 && !utf8.RuneStart(s[end]) {
		end--
	}
	return s[:end]
}

func nullable(s string, limit int) *string {
	if s = clean(s, limit); s == "" {
		return nil
	}
	return &s
}

// uuidValue turns a missing or malformed id into NULL.
func uuidValue(id domain.ID) pgtype.UUID {
	var u pgtype.UUID
	if err := u.Scan(string(id)); err != nil {
		return pgtype.UUID{}
	}
	return u
}

func clampUSD(v domain.USD) domain.USD { return min(max(v, -maxUSD), maxUSD) }

func numeric(v *domain.USD) pgtype.Numeric {
	if v == nil {
		return pgtype.Numeric{}
	}
	return pgtype.Numeric{Int: big.NewInt(int64(clampUSD(*v))), Exp: -9, Valid: true}
}

func count(v *int64) *int32 {
	if v == nil {
		return nil
	}
	n := int32(min(max(*v, 0), math.MaxInt32))
	return &n
}

func milliseconds(d time.Duration) int32 {
	return int32(min(max(d.Milliseconds(), 0), math.MaxInt32))
}
