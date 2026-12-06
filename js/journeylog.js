/* js/journeylog.js
   Journey Log: Flight Times (OOOI), delays, arrival fuel and crew assignment.
*/

const JL_DELAY_CODES = [
  ['11', 'Late check-in / acceptance'],
  ['12', 'Late passenger boarding'],
  ['15', 'Baggage processing'],
  ['21', 'Cargo documentation / loading'],
  ['41', 'Aircraft defects / maintenance'],
  ['43', 'Ramp handling equipment'],
  ['44', 'Late cabin cleaning'],
  ['45', 'Late fuelling / fuel bowser delay'],
  ['46', 'Late catering'],
  ['71', 'Weather at departure'],
  ['72', 'Weather at destination'],
  ['75', 'De-icing / anti-icing'],
  ['81', 'ATFM slot / air traffic flow management'],
  ['82', 'ATC equipment failure'],
  ['89', 'ATC enroute restriction'],
  ['93', 'Aircraft rotation / late incoming aircraft']
];

function jlFormatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '--:--';
  const minutes = Math.round(value / 60);
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' +
    String(minutes % 60).padStart(2, '0');
}

function jlDurationBetween(start, end) {
  const a = Number(start), b = Number(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return b - a;
}

function jlFormatFuel(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number).toLocaleString('en-US') : '—';
}

function jlSaveState(patch) {
  if (!currentFlightId) return;
  const flight = getFlight(currentFlightId);
  if (!flight) return;
  if (!flight.state) flight.state = {};
  if (!flight.state.journeyLog) flight.state.journeyLog = {};
  Object.assign(flight.state.journeyLog, patch);
  updateFlightState(currentFlightId, { journeyLog: flight.state.journeyLog });
}

function jlPopulateDelayCodes() {
  [1, 2, 3].forEach(index => {
    const select = document.getElementById('jl-delay-' + index + '-code');
    if (!select || select.dataset.optionsReady === 'true') return;
    select.innerHTML = '<option value="">Select code</option>' +
      JL_DELAY_CODES.map(([code, label]) =>
        '<option value="' + code + '">' + code + ' – ' + label + '</option>').join('');
    select.dataset.optionsReady = 'true';
  });
}

function renderJourneyTimes(flight) {
  if (!flight) return;
  const data = flight.raw || {};
  const times = data.times || {};
  const fuel = data.fuel || {};
  const jlState = (flight.state && flight.state.journeyLog) || {};
  const jlTimes = jlState.times || {};
  const jlFuel = jlState.fuel || {};
  const savedDelays = Array.isArray(jlState.delays) ? jlState.delays : [];

  const setT = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };
  const setVal = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.value = value || '';
  };

  setT('jl-sched-out', unixToHHMM(times.sched_out));
  setT('jl-est-out', unixToHHMM(times.est_out || times.sched_out));
  setVal('jl-act-out', jlTimes.actOut);
  setT('jl-sched-off', unixToHHMM(times.sched_off));
  setT('jl-est-off', unixToHHMM(times.est_off || times.sched_off));
  setVal('jl-act-off', jlTimes.actOff);
  setT('jl-sched-on', unixToHHMM(times.sched_on));
  setT('jl-est-on', unixToHHMM(times.est_on || times.sched_on));
  setVal('jl-act-on', jlTimes.actOn);
  setT('jl-sched-in', unixToHHMM(times.sched_in));
  setT('jl-est-in', unixToHHMM(times.est_in || times.sched_in));
  setVal('jl-act-in', jlTimes.actIn);

  // Restore the single manually entered arrival-fuel value.
  const plannedBlockFuel = Number(fuel.plan_ramp);
  const plannedLandingFuel = Number(fuel.plan_landing);
  setVal('jl-fuel-act-lnd', jlFuel.actLnd);

  jlPopulateDelayCodes();
  [1, 2, 3].forEach(index => {
    const legacy = savedDelays[index - 1] || {};
    setVal('jl-delay-' + index + '-min', legacy.min);
    setVal('jl-delay-' + index + '-code', legacy.code);
  });

  function updateJlCalculations() {
    const actualValues = {
      actOut: document.getElementById('jl-act-out')?.value || '',
      actOff: document.getElementById('jl-act-off')?.value || '',
      actOn: document.getElementById('jl-act-on')?.value || '',
      actIn: document.getElementById('jl-act-in')?.value || ''
    };
    const baseUnix = Number(times.sched_out) || Number(times.est_out) || Math.floor(Date.now() / 1000);
    const actualUnix = {
      out: parseHHMM(actualValues.actOut, baseUnix),
      off: parseHHMM(actualValues.actOff, baseUnix),
      on: parseHHMM(actualValues.actOn, baseUnix),
      in: parseHHMM(actualValues.actIn, baseUnix)
    };

    [['out', 'sched_out'], ['off', 'sched_off'], ['on', 'sched_on'], ['in', 'sched_in']]
      .forEach(([phase, scheduledKey]) => {
        const actual = actualUnix[phase], scheduled = Number(times[scheduledKey]);
        const deltaElement = document.getElementById('jl-delta-' + phase);
        const deltaMinutes = actual && Number.isFinite(scheduled)
          ? Math.round((actual - scheduled) / 60) : null;
        setT('jl-delta-' + phase, deltaMinutes !== null
          ? ((deltaMinutes > 0 ? '+' : '') + deltaMinutes + 'm') : '—');
        if (deltaElement) {
          deltaElement.classList.remove('delta-early', 'delta-late');
          if (deltaMinutes !== null && deltaMinutes !== 0) {
            deltaElement.classList.add(deltaMinutes < 0 ? 'delta-early' : 'delta-late');
          }
        }
      });

    const scheduledFlight = jlDurationBetween(times.sched_off, times.sched_on);
    const estimatedFlight = jlDurationBetween(times.est_off || times.sched_off, times.est_on || times.sched_on);
    const scheduledBlock = jlDurationBetween(times.sched_out, times.sched_in);
    const estimatedBlock = jlDurationBetween(times.est_out || times.sched_out, times.est_in || times.sched_in);
    const actualFlight = actualUnix.off && actualUnix.on
      ? jlDurationBetween(actualUnix.off, actualUnix.on) : null;
    const actualBlock = actualUnix.out && actualUnix.in
      ? jlDurationBetween(actualUnix.out, actualUnix.in) : null;

    setT('jl-sched-flight-time', jlFormatDuration(scheduledFlight ?? times.sched_time_enroute));
    setT('jl-est-flight-time', jlFormatDuration(estimatedFlight ?? times.est_time_enroute ?? times.sched_time_enroute));
    setT('jl-total-flight-time', jlFormatDuration(actualFlight));
    setT('jl-sched-block-time', jlFormatDuration(scheduledBlock ?? times.sched_block));
    setT('jl-est-block-time', jlFormatDuration(estimatedBlock ?? times.est_block ?? times.sched_block));
    setT('jl-total-block-time', jlFormatDuration(actualBlock));

    const arrivalFuel = document.getElementById('jl-fuel-act-lnd')?.value;
    const arrivalNumber = arrivalFuel === '' ? null : Number(arrivalFuel);
    const actualBurn = arrivalNumber !== null && Number.isFinite(arrivalNumber) &&
      Number.isFinite(plannedBlockFuel) ? plannedBlockFuel - arrivalNumber : null;
    const plannedBurn = Number.isFinite(plannedBlockFuel) && Number.isFinite(plannedLandingFuel)
      ? plannedBlockFuel - plannedLandingFuel : null;
    setT('jl-fuel-burn-off', actualBurn === null ? '—' : jlFormatFuel(actualBurn));
    const fuelDeltaElement = document.getElementById('jl-fuel-delta');
    const fuelDelta = actualBurn === null || plannedBurn === null
      ? null : Math.round(actualBurn - plannedBurn);
    setT('jl-fuel-delta', fuelDelta === null
      ? '—' : ((fuelDelta > 0 ? '+' : '') + jlFormatFuel(fuelDelta)));
    if (fuelDeltaElement) {
      fuelDeltaElement.classList.remove('delta-early', 'delta-late');
      if (fuelDelta !== null && fuelDelta !== 0) {
        fuelDeltaElement.classList.add(fuelDelta < 0 ? 'delta-early' : 'delta-late');
      }
    }

    const delays = [1, 2, 3].map(index => ({
      min: document.getElementById('jl-delay-' + index + '-min')?.value || '',
      code: document.getElementById('jl-delay-' + index + '-code')?.value || ''
    })).filter(delay => delay.min !== '' || delay.code !== '');

    jlSaveState({
      times: actualValues,
      fuel: { actLnd: arrivalFuel || '' },
      delays
    });
  }

  ['jl-act-out', 'jl-act-off', 'jl-act-on', 'jl-act-in', 'jl-fuel-act-lnd',
    'jl-delay-1-min', 'jl-delay-1-code', 'jl-delay-2-min', 'jl-delay-2-code',
    'jl-delay-3-min', 'jl-delay-3-code'].forEach(id => {
    const element = document.getElementById(id);
    if (element) {
      element.oninput = updateJlCalculations;
      element.onchange = updateJlCalculations;
    }
  });

  updateJlCalculations();
}

function renderJourneyDelays(flight) {
  if (!flight) return;
  const crew = flight.raw?.crew || {};
  const setT = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  const validCrewValue = (value, fallback) =>
    value && String(value).trim() && !String(value).includes('.......')
      ? String(value).trim() : fallback;
  setT('jl-crew-cpt', validCrewValue(crew.cpt, '—'));
  setT('jl-crew-fo', validCrewValue(crew.fo, 'FIRST OFFICER'));
  setT('jl-crew-dx', validCrewValue(crew.dx, 'DISPATCH OPS'));
}
