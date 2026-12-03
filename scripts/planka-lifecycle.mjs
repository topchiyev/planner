import { command, MigrationError } from './planka-source.mjs';

const fail = (message) => {
  throw new MigrationError(message);
};
const failure =
  'Cannot establish the state of the declared Planka service. No unrelated service will be operated.';

function dockerState(source) {
  const ids = command('docker', [...source.composeArgs, 'ps', '-a', '-q', 'planka'], {}, failure)
    .trim()
    .split(/\s+/u);
  if (ids.length !== 1 || !/^[a-f0-9]{12,64}$/u.test(ids[0])) fail(failure);
  // Inspect the selected container only. Do not emit configuration to logs.
  const inspected = JSON.parse(
    command('docker', ['inspect', '--type', 'container', '--', ids[0]], {}, failure),
  );
  const current = inspected[0];
  if (
    inspected.length !== 1 ||
    current.Config.Image !== source.expectedImage ||
    !['created', 'exited', 'running', ...(source.pauseSource ? ['paused'] : [])].includes(
      current.State.Status,
    )
  )
    fail(failure);
  if (source.storage.type !== 's3') {
    const mounted = current.Mounts.filter(({ Destination }) => Destination === '/app/data');
    if (
      mounted.length !== 1 ||
      mounted[0].Type !== source.storage.type ||
      (source.storage.type === 'volume'
        ? mounted[0].Name !== source.storage.volumeName
        : mounted[0].Source !== source.storage.source)
    )
      fail('The running Planka storage does not match its declared Compose mount.');
  }
  if (source.termsMount) {
    const mounted = current.Mounts.filter(({ Destination }) => Destination === '/app/terms/custom');
    if (mounted.length !== 1 || ![mounted[0].Source, mounted[0].Name].includes(source.termsMount))
      fail('The running Planka terms mount does not match the declared configuration.');
  }
  return {
    id: current.Id,
    running: current.State.Running && !current.State.Paused,
    paused: current.State.Paused === true,
  };
}

export function sourceState(source) {
  if (source.method === 'compose') return dockerState(source);
  const raw = command(
    'systemctl',
    ['show', '--property=LoadState,ActiveState,SubState', '--', source.unit],
    {},
    failure,
  );
  if (!/^LoadState=loaded$/mu.test(raw) || !/^ActiveState=(active|inactive|failed)$/mu.test(raw))
    fail(failure);
  if (/^ActiveState=active$/mu.test(raw) && !/^SubState=running$/mu.test(raw)) fail(failure);
  return { id: source.unit, running: /^ActiveState=active$/mu.test(raw) };
}

export function setSourceRunning(source, expectedId, running) {
  const current = sourceState(source);
  if (current.id !== expectedId)
    fail('The declared Planka service changed during migration; refusing to operate it.');
  if (current.running !== running) {
    const action = running ? 'start' : 'stop';
    if (source.pauseSource) {
      if (running && !current.paused)
        fail(
          'The Planka container exited; recover with its normal lifecycle. The migrator will not restart it.',
        );
      command(
        'docker',
        [running ? 'unpause' : 'pause', expectedId],
        {},
        'Cannot pause or unpause the selected Planka container.',
      );
    } else if (source.method === 'compose') {
      if (current.paused)
        fail('The selected Planka container is paused. Restore its prior state before continuing.');
      command(
        'docker',
        [...source.composeArgs, action, 'planka'],
        { timeout: 120_000 },
        'Planka could not be stopped or started; check the declared service.',
      );
    } else
      command(
        'systemctl',
        [action, '--', source.unit],
        { timeout: 120_000 },
        'Planka could not be stopped or started; check the declared service.',
      );
  }
  const final = sourceState(source);
  if (
    current.id !== final.id ||
    final.running !== running ||
    (source.pauseSource && final.paused !== !running)
  )
    fail('The declared Planka service did not reach the required running state.');
}
