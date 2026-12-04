const express = require("express");
const { randomUUID } = require("node:crypto");
const Supplier = require("../models/supplier.model");

const api = express.Router();
const fields = { name: 255, address: 255, city: 100, state: 100, email: 255, phone: 50 };

api.use((req, res, next) => {
    const requestId = randomUUID();
    const started = Date.now();
    res.set("X-Request-Id", requestId);
    res.on("finish", () => console.log(JSON.stringify({
        event: "supplier_api_request",
        requestId,
        method: req.method,
        route: req.route?.path || "unmatched",
        status: res.statusCode,
        durationMs: Date.now() - started
    })));
    next();
});

api.use(express.json());

api.param("id", (req, res, next, id) => {
    if (!/^[1-9][0-9]*$/.test(id) || Number(id) > 4294967295) {
        return res.status(400).json({ error: "Invalid supplier ID" });
    }
    next();
});

function validateSupplier(req, res, next) {
    if (!req.is("application/json")) {
        return res.status(415).json({ error: "Send an application/json body" });
    }
    const data = {};
    const invalid = [];
    for (const [field, limit] of Object.entries(fields)) {
        const value = req.body?.[field];
        if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
            invalid.push(field);
        } else {
            data[field] = value.trim();
        }
    }
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) invalid.push("email");
    if (invalid.length) return res.status(400).json({ error: "Invalid supplier fields", fields: invalid });
    req.supplier = data;
    next();
}

function respond(res, status, error, data) {
    if (error?.kind === "not_found") return res.status(404).json({ error: "Supplier not found" });
    if (error) {
        console.error(JSON.stringify({
            event: "supplier_api_database_error",
            requestId: res.get("X-Request-Id"),
            code: error.code || "UNKNOWN"
        }));
        return res.status(503).json({ error: "Supplier database unavailable" });
    }
    if (status === 204) return res.status(status).end();
    if (status === 201) res.location(`/admin/api/suppliers/${data.id}`);
    return res.status(status).json(data);
}

api.get("/suppliers", (req, res) => Supplier.getAll((err, data) => respond(res, 200, err, data)));
api.get("/suppliers/:id", (req, res) =>
    Supplier.findById(req.params.id, (err, data) => respond(res, 200, err, data)));
api.post("/suppliers", validateSupplier, (req, res) =>
    Supplier.create(req.supplier, (err, data) => respond(res, 201, err, data)));
api.put("/suppliers/:id", validateSupplier, (req, res) =>
    Supplier.updateById(Number(req.params.id), req.supplier, (err, data) => respond(res, 200, err, data)));
api.delete("/suppliers/:id", (req, res) =>
    Supplier.delete(req.params.id, err => respond(res, 204, err)));

api.use((req, res) => res.status(404).json({ error: "API route not found" }));
api.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON" });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Request body too large" });
    return res.status(500).json({ error: "Unexpected API error" });
});

module.exports = api;
