class ContactsRegistry {
  async readContacts() { throw new Error('readContacts not implemented'); }
  async clearDelivery(rows) { throw new Error('clearDelivery not implemented'); }
  async writeDelivery(updates) { throw new Error('writeDelivery not implemented'); }
}

module.exports = { ContactsRegistry };
