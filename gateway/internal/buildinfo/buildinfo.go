// Package buildinfo names the running build.
package buildinfo

// Version is set at link time with
// -ldflags "-X github.com/p-arndt/uprox/gateway/internal/buildinfo.Version=1.0.0"
// and never written at run time.
var Version = "dev"
