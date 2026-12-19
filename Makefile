.PHONY: test-backend test-frontend up-local down-local load-test

test-backend:
	cd apps/backend && npm test

test-frontend:
	cd apps/frontend && npm test -- --watchAll=false && npm run build

up-local:
	docker compose up --build -d

down-local:
	docker compose down -v

load-test:
	k6 run benchmarks/k6-cache-load.js
