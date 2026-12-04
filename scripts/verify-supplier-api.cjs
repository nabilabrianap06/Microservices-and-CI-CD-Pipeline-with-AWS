const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runId = randomUUID().slice(0, 8);
const network = `coffee-test-${runId}`;
const db = `${network}-db`;
const app = `${network}-employee`;
const customer = `${network}-customer`;
const tlsVolume = `${network}-tls`;
const image = process.argv[2] || "coffee-employee";
const customerImage = process.argv[3];
const password = randomUUID();

function docker(...args) {
    return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

async function request(base, method, route = "", body) {
    const response = await fetch(base + route, {
        method,
        ...(body === undefined ? {} : {
            headers: { "Content-Type": "application/json" },
            body: typeof body === "string" ? body : JSON.stringify(body)
        }),
        signal: AbortSignal.timeout(6000)
    });
    const data = response.status === 204 ? null : await response.json();
    return { status: response.status, data, requestId: response.headers.get("X-Request-Id"),
        location: response.headers.get("Location") };
}

async function waitForRead(base, route = "") {
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
        try {
            const result = await request(base, "GET", route);
            if (result.status === 200) return result;
        } catch (error) {
            if (!(error instanceof TypeError) && error.name !== "TimeoutError") throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error("Supplier API did not become ready");
}

async function verify() {
    docker("network", "create", network);
    docker("volume", "create", tlsVolume);
    docker("run", "--rm", "--mount", `type=volume,src=${tlsVolume},dst=/tls`,
        "--entrypoint", "sh", "mysql:8.4", "-ec",
        "openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=mysql " +
        "-addext subjectAltName=DNS:mysql -keyout /tls/key.pem -out /tls/ca.pem" +
        " && chown mysql:mysql /tls/key.pem && chmod 600 /tls/key.pem && chmod 644 /tls/ca.pem");
    docker("run", "-d", "--name", db, "--network", network, "--network-alias", "mysql",
        "-e", "MYSQL_DATABASE=COFFEE", "-e", "MYSQL_USER=nodeapp",
        "-e", `MYSQL_PASSWORD=${password}`, "-e", "MYSQL_RANDOM_ROOT_PASSWORD=1",
        "--mount", `type=bind,src=${path.join(root, "database", "schema.sql")},dst=/docker-entrypoint-initdb.d/schema.sql,readonly`,
        "--mount", `type=volume,src=${tlsVolume},dst=/tls,readonly`,
        "mysql:8.4", "--ssl-ca=/tls/ca.pem", "--ssl-cert=/tls/ca.pem", "--ssl-key=/tls/key.pem");
    const databaseOptions = [
        "-e", "APP_DB_HOST=mysql", "-e", "APP_DB_USER=nodeapp",
        "-e", `APP_DB_PASSWORD=${password}`, "-e", "APP_DB_NAME=COFFEE",
        "-e", "APP_DB_SSL_CA_FILE=/tls/ca.pem",
        "--mount", `type=volume,src=${tlsVolume},dst=/tls,readonly`
    ];
    docker("run", "-d", "--name", app, "--network", network, "-p", "127.0.0.1::8080",
        ...databaseOptions, image);
    const apiAddress = () => "http://" + docker("port", app, "8080/tcp") + "/admin/api/suppliers";
    let base = apiAddress();
    await waitForRead(base);
    const payload = {
        name: "Week 14 Test Supplier", address: "1 Demo Street", city: "Yogyakarta",
        state: "DIY", email: "week14@example.test", phone: "081234567890"
    };
    assert.equal((await request(base, "POST", "", { name: "Incomplete" })).status, 400);
    assert.equal((await request(base, "POST", "", "{")).status, 400);
    assert.equal((await request(base, "GET", "/no-id")).status, 400);
    const create = await request(base, "POST", "", payload);
    assert.equal(create.status, 201);
    const route = "/" + create.data.id;
    assert.equal(create.location, "/admin/api/suppliers" + route);
    assert.deepEqual((await request(base, "GET", route)).data, create.data);
    const update = await request(base, "PUT", route, { ...payload, name: "Week 14 Updated Supplier" });
    assert.equal(update.status, 200);
    assert.equal(update.data.name, "Week 14 Updated Supplier");
    if (customerImage) {
        docker("run", "-d", "--name", customer, "--network", network, "-p", "127.0.0.1::8080",
            ...databaseOptions, customerImage);
        const address = "http://" + docker("port", customer, "8080/tcp") + "/suppliers";
        const deadline = Date.now() + 20_000;
        let rendered = false;
        while (!rendered && Date.now() < deadline) {
            const response = await fetch(address, { signal: AbortSignal.timeout(3000) }).catch(() => null);
            rendered = response?.status === 200 && (await response.text()).includes(update.data.name);
            if (!rendered) await new Promise(resolve => setTimeout(resolve, 500));
        }
        assert(rendered, "Customer page did not show the updated supplier");
        console.log(JSON.stringify({ check: "customer_read", status: 200, supplier: update.data.name }));
    }
    console.log(JSON.stringify({ check: "create_read_update", id: create.data.id,
        create: create.status, update: update.status, stored: update.data }));

    const startedAt = () => docker("inspect", "--format", "{{.State.StartedAt}}", app);
    const firstStart = startedAt();
    docker("restart", app);
    base = apiAddress();
    const persisted = await waitForRead(base, route);
    const secondStart = startedAt();
    assert.notEqual(secondStart, firstStart);
    assert.deepEqual(persisted.data, update.data);
    console.log(JSON.stringify({ check: "persisted_after_employee_restart", firstStart,
        secondStart, id: persisted.data.id, name: persisted.data.name, status: persisted.status }));

    docker("stop", db);
    const unavailable = await request(base, "GET", route);
    assert.equal(unavailable.status, 503);
    docker("start", db);
    const recovered = await waitForRead(base, route);
    assert.equal(startedAt(), secondStart);
    assert.deepEqual(recovered.data, update.data);
    console.log(JSON.stringify({ check: "recovered_after_database_outage", failure: unavailable.status,
        recovery: recovered.status, sameEmployeeProcess: true, sameRecord: true }));

    const removed = await request(base, "DELETE", route);
    assert.equal(removed.status, 204);
    const deleted = await request(base, "GET", route);
    assert.equal(deleted.status, 404);
    assert.equal(await request(base, "GET").then(r => r.data.some(item => item.id === create.data.id)), false);
    console.log(JSON.stringify({ check: "delete_and_confirm", delete: removed.status, readAfterDelete: deleted.status }));

    const logs = docker("logs", app).split(/\r?\n/).filter(line => line.startsWith('{"event":'));
    // A database error is written to stderr. Merge the two streams for the evidence.
    const { spawnSync } = require("node:child_process");
    const stderr = spawnSync("docker", ["logs", app], { encoding: "utf8" }).stderr;
    const errors = stderr.split(/\r?\n/).filter(line => line.startsWith('{"event":')).map(JSON.parse);
    assert(logs.map(JSON.parse).some(event => event.requestId === unavailable.requestId && event.status === 503));
    assert(errors.some(event => event.requestId === unavailable.requestId));
    for (const line of logs) console.log(line);
    for (const error of errors) console.log(JSON.stringify(error));
}

verify().catch(error => {
    // Avoid displaying Docker command arguments, which may contain the test password.
    console.error(error instanceof assert.AssertionError ? error.message : "Verification failed: " + (error.code || error.name));
    process.exitCode = 1;
}).finally(() => {
    const containers = customerImage ? [app, db, customer] : [app, db];
    for (const args of [["rm", "-fv", ...containers], ["network", "rm", network], ["volume", "rm", tlsVolume]]) {
        try { docker(...args); } catch { /* A resource may not have been created. */ }
    }
});
