# The same commands as in package.json, for people who prefer make.
.PHONY: setup dev docker lint test contracts e2e audit ci format

setup dev lint test contracts e2e format:
	@npm run --silent $@

docker:
	@npm run --silent dev:docker

audit:
	@npm run --silent audit:all

ci:
	@npm run --silent ci:local
