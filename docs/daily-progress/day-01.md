# Day 1 - Local Environment Setup

## Infrastructure
- Windows with WSL 2
- Red Hat Enterprise Linux 10
- MobaXterm terminal
- Non-root DevOps user with sudo access
- Node.js 24 and npm 11
- Docker Engine and Docker Compose plugin
- MongoDB 7 with persistent Docker volume

## GitHub Setup
- Created CloudCart DevOps SRE repository
- Configured Git and SSH authentication
- Pushed initial application source code
- Configured .gitignore for sensitive files

## Application Deployment
- Installed application dependencies
- Configured environment variables
- Generated JWT and internal API secrets
- Seeded six sample products
- Started frontend, API gateway and three microservices

## Application Ports
- Frontend: 3000
- API Gateway: 8080
- User Service: 4001
- Product Service: 4002
- Order Service: 4003
- MongoDB: 27017

## SRE Failure Simulation
- Intentionally stopped MongoDB
- Product Service health endpoint returned HTTP 200
- Product Service readiness returned HTTP 503
- API Gateway readiness returned HTTP 503
- Restarted MongoDB
- Both tested readiness endpoints recovered to HTTP 200
- Observed failure-to-recovery check interval: 41 seconds
- No manual application restart was required

## Security Assessment
- API Gateway runtime audit: 0 vulnerabilities
- Critical MongoDB driver vulnerabilities identified
- Actual environment files excluded from Git
- Production deployment blocked pending remediation

## Next Steps
- Containerize all five applications
- Implement multi-stage Docker builds
- Optimize container images
- Remediate vulnerable dependencies
