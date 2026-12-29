/** Une demande que l'API refuse, avec de quoi l'expliquer : un code pour l'appli, une phrase pour la personne. */
export class Refusal extends Error {
  constructor(status, code, message, headers = {}) { super(message); Object.assign(this, { status, code, headers }); }
}
