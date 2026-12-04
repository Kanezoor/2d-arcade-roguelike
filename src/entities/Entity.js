export function takeDamage(context) {
  const damage = Number.isFinite(context?.finalDamage)
    ? context.finalDamage
    : Math.max(0, Number(context?.baseDamage) || 0);
  this.health -= damage;
  return damage;
}
