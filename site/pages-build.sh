#!/bin/sh
# Cloudflare Pages builds this static editor from the two scoped lockfiles.
set -eu
npm ci --prefix preview --ignore-scripts --no-audit --no-fund
npm ci --prefix site --ignore-scripts --no-audit --no-fund
if [ "${CF_PAGES_BRANCH:-}" = 'site/stickmankit' ]; then
  node site/build.mjs --public
  KIT_PUBLIC=1 node --test site/site.test.mjs
else
  node site/build.mjs
  node --test site/site.test.mjs
fi
