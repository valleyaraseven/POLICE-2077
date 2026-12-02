"use strict";

function all(db, sql, params = []) {
	return new Promise((resolve, reject) => {
		db.all(sql, params, (error, rows) => {
			if (error) return reject(error);
			resolve(rows);
		});
	});
}

async function loadAgricultureContext({ db, user, limit = 50 }) {
	if (!db || typeof db.all !== "function") {
		throw new TypeError("Se requiere una conexión SQLite compatible con db.all().");
	}
	if (!user || user.id === undefined || user.id === null) {
		throw new TypeError("La sesión debe proporcionar un usuario autenticado con id.");
	}

	const isAdmin = user.role === "admin";
	const recordFilter = isAdmin ? "" : " WHERE invoices.user_id = ?";
	const recordParams = isAdmin ? [] : [user.id];

	const [inventory, orders, tokens, purchases, audit] = await Promise.all([
		all(
			db,
			"SELECT name, price, quantity FROM products ORDER BY name LIMIT ?",
			[limit],
		),
		all(
			db,
			`SELECT invoices.invoice_id, users.name AS buyer_name, invoices.status
			 FROM invoices
			 JOIN users ON invoices.user_id = users.id${recordFilter}
			 ORDER BY invoices.date DESC LIMIT ?`,
			[...recordParams, limit],
		),
		all(
			db,
			`SELECT AgriToken.invoice_id, users.name AS buyer_name,
			        AgriToken.valor_respaldo, AgriToken.estado
			 FROM AgriToken
			 JOIN invoices ON AgriToken.invoice_id = invoices.invoice_id
			 JOIN users ON invoices.user_id = users.id${recordFilter}
			 ORDER BY AgriToken.id_token DESC LIMIT ?`,
			[...recordParams, limit],
		),
		all(
			db,
			`SELECT invoices.invoice_id, users.name AS buyer_name,
			        invoices.date, invoices.total
			 FROM invoices
			 JOIN users ON invoices.user_id = users.id${recordFilter}
			 ORDER BY invoices.date DESC LIMIT ?`,
			[...recordParams, limit],
		),
		isAdmin
			? all(
					db,
					`SELECT system_logs.fecha, system_logs.action,
					        users.name AS user_name
					 FROM system_logs
					 LEFT JOIN users ON system_logs.user_id = users.id
					 ORDER BY system_logs.fecha DESC LIMIT ?`,
					[limit],
				)
			: Promise.resolve([]),
	]);

	return { inventory, orders, tokens, purchases, audit };
}

module.exports = { loadAgricultureContext };
