/** Runs every minute (TURN-06): closes work whose worker died. */
export async function process({ container }) {
  await container.skeleton.sweep();
}
