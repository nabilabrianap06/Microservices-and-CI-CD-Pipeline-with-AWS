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

## Run with Docker

1. Set up a reachable MySQL database. On an empty instance, run `database/schema.sql` as a database administrator. Create an application user with access to `COFFEE.suppliers`. The application uses the same connection settings for both services.
2. Copy `.env.example` to `.env` and enter the database host, user, password, and database name. For a MySQL server running on the Docker Desktop host, use `host.docker.internal` as the host.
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
2. Set up two ECS Fargate services in the same cluster. Use port `8080` for both containers. Substitute the AWS account ID and RDS hostname in the task templates. Supply the database user and password through the deployment environment. In an account with Secrets Manager access, inject the password through an ECS secret reference and grant the execution role permission to read that secret.
3. Route requests through an Application Load Balancer. Send default traffic to the customer service. Send `/admin` and `/admin/*` to employee only for the approved source IP. Allow the task security group to receive port 8080 from the load balancer security group.
4. Use separate CodePipeline and CodeDeploy configurations for each service. In the lab, CodeCommit supplied the AppSpec and task definition and ECR supplied the image. Map ECR to `IMAGE1_NAME` and use a pair of target groups for each CodeDeploy blue/green deployment.
5. Check the pipeline results, the ECS task counts, and both supplier pages. The lab check showed three customer tasks and one employee task running.

The GitHub copy contains source code and templates. The lab pipelines were connected to the original CodeCommit repositories.
