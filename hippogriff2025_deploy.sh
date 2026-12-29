#!/bin/bash
# runs the scripts to deploy an app update
# to the hippogriff2025 server
# This will be the new production server once it's tested
# https://twistedthreadstest.org/

./.deploy/common/initiate.sh .deploy/hippogriff2025/.env https://twistedthreadstest.org
