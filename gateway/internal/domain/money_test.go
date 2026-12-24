package domain

import "testing"

func TestUSDRoundTrip(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"0": "0.000000000", "12.5": "12.500000000", "-0.000000001": "-0.000000001",
		"1.1234567899": "1.123456789", "9000000000": "9000000000.000000000",
	} {
		v, err := ParseUSD(in)
		if err != nil || v.String() != want {
			t.Errorf("ParseUSD(%q) = %s, %v; want %s", in, v, err, want)
		}
	}
	for _, in := range []string{"", "NaN", "1e5", "99999999999999", "1.-5"} {
		if v, err := ParseUSD(in); err == nil {
			t.Errorf("ParseUSD(%q) = %s, want an error", in, v)
		}
	}
}
