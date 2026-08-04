class GroupRegistry {
  async syncGroups(groups) { throw new Error('syncGroups not implemented'); }
  async getGroupsByTag(tag) { throw new Error('getGroupsByTag not implemented'); }
  async getAllTags() { throw new Error('getAllTags not implemented'); }
}

module.exports = { GroupRegistry };
