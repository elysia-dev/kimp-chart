#!/bin/bash
echo "Starting with xvfb..."
xvfb-run --auto-servernum --server-args="-screen 0 1920x1080x24" pnpm start
