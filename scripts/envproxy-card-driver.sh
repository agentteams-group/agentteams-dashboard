#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
export ENVPROXY_TEST_SERVER=$1 ENVPROXY_TEST_WORKER=$2
exec node node_modules/vitest/vitest.mjs run src/components/dashboard/credential-approvals.test.tsx -t 'resolves Docker requests'
