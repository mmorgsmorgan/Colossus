export const TECHNIQUE_HEIGHT=12;
export const THROW_HEIGHT=30;
export const GRAPPLE_WINDUP=.28;
export const GRAPPLE_HOLD=1.1;
export const GRAPPLE_COOLDOWN=2.4;
export const grappleWindupTime=actor=>actor.role==='juggernaut'?.46:GRAPPLE_WINDUP;
export const stompWindupTime=actor=>actor.role==='juggernaut'?.55:.19;

export const GRAPPLE_STATE=['grabWindup','grabCooldown','grabTarget','grabbedBy','grabTime'];
export const ROCK_HEIGHT=4;
export const ROCK_LIFT=.40;
export const ROCK_WINDUP=.36;
export const ROCK_FOLLOW_THROUGH=.32;
export const ROCK_STATE=['rockId','rockWindup','rockRelease','rockLift','rockSize'];
