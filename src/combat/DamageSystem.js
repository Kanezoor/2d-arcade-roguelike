function resolveWeapon(context) {
  return context?.weapon ??
    context?.source?.weapon ??
    context?.source?.projectile?.weapon ??
    context?.source?.projectile?.owner?.activeWeapon ??
    null;
}

function isWeaponDamageTarget(target) {
  return Boolean(
    target &&
    target.health !== undefined &&
    (target.sprite?.enemy === target || target.sprite?.boss === target || target.isBoss === true)
  );
}

export default class DamageSystem {
  static apply(context) {
    if (!context?.target || typeof context.target.takeDamage !== "function") {
      return false;
    }

    const weapon = resolveWeapon(context);
    const target = context.target;
    const beforeHealth = Number.isFinite(target.health) ? target.health : null;
    const result = target.takeDamage(context);

    // Record actual health removed, not requested damage. This includes
    // Guardian protection and any other target-side damage mitigation.
    if (weapon && beforeHealth !== null && isWeaponDamageTarget(target)) {
      const afterHealth = Number.isFinite(target.health) ? target.health : beforeHealth;
      const appliedDamage = Math.max(0, beforeHealth - afterHealth);
      if (appliedDamage > 0) {
        const scene = weapon.scene ?? target.scene ?? context.source?.scene ?? null;
        scene?.weaponTestingLab?.recordDamage?.(weapon, target, {
          requestedDamage: context.baseDamage,
          appliedDamage,
          timestamp: scene?.time?.now ?? 0,
          phase: context.weaponPhase,
        });
      }
    }

    return result;
  }
}
