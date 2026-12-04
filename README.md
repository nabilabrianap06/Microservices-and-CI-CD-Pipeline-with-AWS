# Coffee Suppliers on AWS

This Week 12 cloud computing project splits a coffee supplier directory into two Node.js services. Customers can view the supplier list. Staff can add, edit, and remove supplier records from the admin pages. The services use the same MySQL database and can be deployed and scaled separately.

## Repository layout

| Folder | Contents |
| --- | --- |
| `customer/` | Read-only customer pages and Docker image |
| `employee/` | Staff pages for managing suppliers and Docker image |
| `database/` | SQL to create the supplier table in an empty MySQL instance |
| `deployment/` | ECS task definition templates and CodeDeploy AppSpec files |

The application is based on the AWS Academy lab starter code. The application commits were imported from the lab's CodeCommit repository. The deployment templates were copied from the latest deployment revision.

## AWS architecture

```mermaid
flowchart LR
    Browser --> ALB[Application Load Balancer]
    ALB -->|Default route| Customer[Customer target groups and ECS Fargate service]
    ALB -->|Admin routes from the allowed IP| Employee[Employee target groups and ECS Fargate service]
    Customer --> RDS[(RDS MySQL)]
    Employee --> RDS
    Customer --> Logs[CloudWatch Logs]
    Employee --> Logs
    Cloud9[Cloud9 on EC2] --> ECR[Customer and employee ECR repositories]
    ECR --> Pipelines[Customer and employee CodePipeline pipelines]
    CodeCommit[CodeCommit deployment templates] --> Pipelines
    Pipelines --> CodeDeploy[CodeDeploy blue-green deployments]
    CodeDeploy --> Customer
    CodeDeploy --> Employee
```

The Week 14 release uses revision 6 of both ECS task definitions in N. Virginia. CodeDeploy rolled out the images tagged `week14-7e78384` in the lab's private ECR repositories. Both services use RDS MySQL over TLS.

The lab role could not write to Secrets Manager, Parameter Store, or S3, so the live lab release used a database password supplied directly through the ECS task definitions. The repository templates use Secrets Manager for deployments with that permission. The lab password should be rotated and the lab task definitions moved to secret references before reuse.

## Run with Docker

1. Set up a reachable MySQL database. On an empty instance, run `database/schema.sql` as a database administrator. Create an application user with access to `COFFEE.suppliers`. The application uses the same connection settings for both services.
2. Copy `.env.example` to `.env` and enter the database host, user, password, and database name. For a MySQL server running on the Docker Desktop host, use `host.docker.internal` as the host.
   If your MySQL server requires TLS for password authentication, mount its CA certificate in each container and set `APP_DB_SSL_CA_FILE` to the mounted path. The database hostname must match the certificate.
3. Build and start the two containers from this directory.

```sh
docker build -t coffee-customer ./customer
docker build -t coffee-employee ./employee
docker run --rm --name coffee-customer --env-file .env -p 127.0.0.1:8080:8080 coffee-customer
docker run --rm --name coffee-employee --env-file .env -p 127.0.0.1:8081:8080 coffee-employee
```

Run the last two commands in separate terminals. Open `http://localhost:8080/suppliers` to read the list and `http://localhost:8081/admin/suppliers` to add, edit, or delete a test record. Open each service directly during local testing. The navigation links between services use the shared load balancer in AWS.

| Operation | Route |
| --- | --- |
| Read | `GET /suppliers` |
| Create | `POST /admin/supplier-add` |
| Update | `POST /admin/supplier-update` |
| Delete | `POST /admin/supplier-remove/:id` |

## AWS deployment plan

1. Build both Docker images and push them to separate private ECR repositories named `customer` and `employee`.
2. Set up two ECS Fargate services in the same cluster. Use port `8080` for both containers. In the task templates, substitute the AWS account ID, RDS hostname, and ARN of the Secrets Manager secret that contains the application database password. Grant the task execution role `secretsmanager:GetSecretValue` for that secret. Use the application database user for both services.
3. Route requests through an Application Load Balancer. Send default traffic to the customer service. Send `/admin` and `/admin/*` to employee only for the approved source IP. Allow the task security group to receive port 8080 from the load balancer security group.
4. Use separate CodePipeline and CodeDeploy configurations for each service. In the lab, CodeCommit supplied the AppSpec and task definition and ECR supplied the image. Map ECR to `IMAGE1_NAME` and use a pair of target groups for each CodeDeploy blue/green deployment.
5. Check the pipeline results, the ECS task counts, and both supplier pages. The lab check showed three customer tasks and one employee task running.

The GitHub copy contains source code and templates. The lab pipelines were connected to the original CodeCommit repositories. To deploy this version, build and push both updated images through the lab's pipelines, one service at a time. Provide `APP_DB_PASSWORD` through the task configuration using an approved secret source. The Docker images include the Amazon RDS CA bundle and verify the certificate and hostname when connecting to an RDS endpoint. Keep the API under `/admin/*` so the existing listener rules protect it on both ports.

## Supplier REST API

Use the employee service to make JSON requests. Its local address is `http://localhost:8081/admin/api/suppliers`. On AWS, use the load balancer from the IPv4 address allowed by the admin rules.

| Method | Path | Success |
| --- | --- | --- |
| GET | `/admin/api/suppliers` | 200 and a list of suppliers |
| GET | `/admin/api/suppliers/:id` | 200 and one supplier |
| POST | `/admin/api/suppliers` | 201, the new supplier, and a Location header |
| PUT | `/admin/api/suppliers/:id` | 200 and the updated supplier |
| DELETE | `/admin/api/suppliers/:id` | 204 |

POST and PUT need a JSON body with `name`, `address`, `city`, `state`, `email`, and `phone`. PUT replaces all six fields. An invalid request returns 400, a missing supplier returns 404, and a database error returns 503.

## Testing and logs

With Docker running, build the images and run the verification script.

```sh
docker build -t coffee-employee ./employee
docker build -t coffee-customer ./customer
node scripts/verify-supplier-api.cjs coffee-employee coffee-customer
```

The script creates an isolated MySQL container with a test TLS certificate, tests the JSON endpoints, and checks whether the customer page shows the updated row. It restarts the employee container and reads the same row, then stops and starts MySQL to check the API's 503 and recovery. It prints the results and removes the containers, network, and certificate volume it created. On AWS, repeat the checks on a dedicated test setup and use the employee task's stream in the `awslogs-capstone` CloudWatch log group. API logs include the request ID, method, route, status, and duration. Request bodies and database credentials stay out of those entries.

## Cleanup after the demo

1. Save the test output and screenshots before changing the deployment. Remove any temporary supplier records from the demo.
2. Disable automatic triggers for this project's pipelines. Scale the two ECS services to zero and wait for their tasks to stop. Stop the Cloud9 EC2 instance when it is no longer needed.
3. If the project will not be reopened, remove the project-owned ECS services, load balancer, and target groups. Check the load balancer, ECR image storage, artifacts, and CloudWatch Logs for resources that continue to incur charges.
4. Keep shared and lab-provided resources in place. If a database belongs only to the project, retain any required data before removing it. End the lab session once the demo and evidence collection are complete.
