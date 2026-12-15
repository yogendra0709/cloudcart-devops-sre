# Day 2 - Docker Containerization and Reliability

## Docker Implementation
- Created Dockerfiles for all five applications.
- Used Node.js 24 Debian slim base images for backend services.
- Implemented multi-stage builds for React frontend.
- Configured unprivileged Nginx for static file serving.
- Configured .dockerignore to exclude unnecessary and sensitive files.
- Implemented non-root execution in application images.
- Built and versioned images as 1.0.0 and 1.0.1.

## Image Optimization
- API Gateway: 350 MB
- User Service: 368 MB
- Product Service: 366 MB
- Order Service: 366 MB
- Frontend: 90.7 MB
- Shared backend image layers: 330.8 MB
- Order Service initial build: 7.3 seconds
- Cached rebuild: 0.8 seconds

## Docker Networking
- Created cloudcart-network using bridge driver.
- Subnet: 172.18.0.0/16
- Gateway: 172.18.0.1
- Connected all six containers to the custom network.
- Verified Docker DNS and database connectivity.
- Used container names instead of hardcoded IP addresses.
- Published frontend and API gateway on localhost.
- Kept microservice ports unpublished.

## Configuration and Security
- Created separate Docker environment files.
- Injected secrets at container runtime.
- Preserved original local environment configuration.
- Identified critical MongoDB driver vulnerabilities.
- Avoided uncontrolled breaking dependency upgrades.
- Production deployment blocked pending remediation.

## Reliability Engineering
- Configured Docker HEALTHCHECK for five applications.
- Configured unless-stopped restart policies.
- Simulated User Service process termination using SIGTERM.
- Verified automatic container restart.
- Restart count increased from 0 to 1.
- Container recovered to healthy state.
- Implemented recreate deployment strategy.

## Deployment Validation
- All five application containers healthy.
- MongoDB container running.
- Frontend health endpoint returned HTTP 200.
- Gateway health and readiness returned HTTP 200.
- Total container memory snapshot: approximately 232.4 MiB.
- Full browser regression testing not yet recorded.

## Pending Tasks
- Remediate MongoDB driver vulnerabilities.
- Implement MongoDB authentication and healthcheck.
- Perform complete image vulnerability scanning.
- Verify full browser regression testing.
- Automate deployment using Docker Compose.
