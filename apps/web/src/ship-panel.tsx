import { useState } from 'react';
import { amount, number } from './format';
import { shipments } from './ship';

export function ShipPanel({ perMinute, fluid, stackSize }: { perMinute: number; fluid: boolean; stackSize?: number }) {
  const unit = fluid ? 'm³' : 'items';
  const [trip, setTrip] = useState('');
  const rows = shipments(perMinute, Number(trip), { fluid, stackSize });
  return (
    <details className="ship-panel">
      <summary>Bring it by train, drone or truck</summary>
      <label>
        Round trip in minutes
        <input
          type="number"
          min={0}
          max={600}
          step="any"
          inputMode="decimal"
          value={trip}
          onChange={(event) => setTrip(event.target.value)}
        />
      </label>
      <p className="card-note">
        The Drone Port and each station show the round trip once a route runs. Include the time to load and unload.
      </p>
      {rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Vehicle</th>
              <th scope="col">A trip</th>
              <th scope="col">Each, a minute</th>
              <th scope="col">Needed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, perTrip, perVehicle, vehicles }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>
                  {number(perTrip)} {unit}
                </td>
                <td>
                  {amount(perVehicle)} {unit}
                </td>
                <td>{number(vehicles)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}
