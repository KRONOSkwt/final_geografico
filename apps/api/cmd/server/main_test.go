package main

import "testing"

func TestEnvOr(t *testing.T) {
	if got := envOr("OJO_DEL_VALLE_TEST_MISSING", "fallback"); got != "fallback" {
		t.Fatalf("envOr missing = %q, want fallback", got)
	}
	t.Setenv("OJO_DEL_VALLE_TEST_SET", "value")
	if got := envOr("OJO_DEL_VALLE_TEST_SET", "fallback"); got != "value" {
		t.Fatalf("envOr set = %q, want value", got)
	}
}
