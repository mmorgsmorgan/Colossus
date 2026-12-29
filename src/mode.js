// Published edition contains only on-device gameplay. Unsupported/legacy
// query parameters can never enable a network session.
export const resolveMode=query=>query.get('mode')==='expedition'?'expedition':'solo';
