'use strict';

const fs = require('fs');
const path = require('path');

class DataStore {
  constructor() {
    /** @type {Map<string, object>} id → transaction */
    this._transactions = new Map();
  }

  ingest(records) {
    let inserted = 0;
    let duplicates = 0;
    const errors = [];

    for (const raw of records) {
      try {
        const tx = this._normalise(raw);
        if (this._transactions.has(tx.id)) {
          duplicates++;
        } else {
          this._transactions.set(tx.id, tx);
          inserted++;
        }
      } catch (err) {
        errors.push(`Record ${raw?.id || '?'}: ${err.message}`);
      }
    }

    return { inserted, duplicates, errors };
  }

  loadFromFile(filePath) {
    if (!fs.existsSync(filePath)) return { inserted: 0, duplicates: 0, errors: [] };
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const records = Array.isArray(raw) ? raw : raw.transactions || [];
    return this.ingest(records);
  }

  saveToFile(filePath) {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(this.all(), null, 2), 'utf8');
  }

  all() {
    return Array.from(this._transactions.values());
  }

  count() {
    return this._transactions.size;
  }

  list(page = 1, limit = 50) {
    const all = this.all();
    const total = all.length;
    const pages = Math.ceil(total / limit);
    const start = (page - 1) * limit;
    return { data: all.slice(start, start + limit), total, page, pages, limit };
  }

  get(id) {
    return this._transactions.get(id) || null;
  }

  isEmpty() {
    return this._transactions.size === 0;
  }

  clear() {
    this._transactions.clear();
  }

  _normalise(raw) {
    if (!raw.id) throw new Error('Missing id');
    if (!raw.acquirer) throw new Error('Missing acquirer');
    if (!raw.country) throw new Error('Missing country');
    if (!raw.status) throw new Error('Missing status');

    const status = raw.status.toLowerCase();
    if (!['approved', 'declined'].includes(status)) {
      throw new Error(`Invalid status: ${raw.status}`);
    }

    return {
      id: String(raw.id),
      timestamp: raw.timestamp || new Date().toISOString(),
      acquirer: String(raw.acquirer),
      country: String(raw.country).toUpperCase(),
      bin: raw.bin ? String(raw.bin).slice(0, 6) : null,
      amount: typeof raw.amount === 'number' ? raw.amount : parseFloat(raw.amount) || 0,
      currency: raw.currency || null,
      status,
      // accept both snake_case (new) and camelCase (legacy seed files)
      decline_code: status === 'declined' ? (raw.decline_code || raw.declineCode || null) : null,
    };
  }
}

module.exports = new DataStore();
