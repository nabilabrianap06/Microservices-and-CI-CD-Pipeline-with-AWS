const { readFileSync } = require("node:fs");
const mysql = require("mysql2");
const dbConfig = require("../config/config");

const Supplier = function (supplier) {
    this.id = supplier.id;
    this.name = supplier.name;
    this.address = supplier.address;
    this.city = supplier.city;
    this.state = supplier.state;
    this.email = supplier.email;
    this.phone = supplier.phone;
};

const caFile = process.env.APP_DB_SSL_CA_FILE ||
    (dbConfig.APP_DB_HOST.endsWith(".rds.amazonaws.com") ? "/etc/ssl/certs/amazon-rds.pem" : "");

const db_connection = mysql.createPool({
    host: dbConfig.APP_DB_HOST,
    user: dbConfig.APP_DB_USER,
    password: dbConfig.APP_DB_PASSWORD,
    database: dbConfig.APP_DB_NAME,
    ssl: caFile ? { ca: readFileSync(caFile), rejectUnauthorized: true, verifyIdentity: true } : undefined
});

Supplier.getAll = result => {
    db_connection.query("SELECT * FROM suppliers", (err, res) => {
        if (err) {
            result(err, null);
            return;
        }
        result(null, res);
    });
};



module.exports = Supplier;
