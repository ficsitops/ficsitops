export const VEHICLES = [
  { id: 'Desc_FreightWagon_C', name: 'Freight Car', slots: 32, m3: 2400 },
  { id: 'Desc_DroneTransport_C', name: 'Drone', slots: 9, m3: null },
  { id: 'Desc_Truck_C', name: 'Truck', slots: 48, m3: null },
  { id: 'Desc_Tractor_C', name: 'Tractor', slots: 25, m3: null },
  { id: 'Desc_FluidTruck_C', name: 'Fluid Truck', slots: null, m3: 3200 },
] as const;

export type Shipment = { name: string; perTrip: number; perVehicle: number; vehicles: number };

export function shipments(
  perMinute: number,
  tripMinutes: number,
  item: { fluid: boolean; stackSize?: number },
): Shipment[] {
  if (!(perMinute > 0) || !(tripMinutes > 0)) return [];
  return VEHICLES.flatMap(({ name, slots, m3 }) => {
    const perTrip = item.fluid ? m3 : slots === null || !item.stackSize ? null : slots * item.stackSize;
    if (!perTrip) return [];
    return [
      {
        name,
        perTrip,
        perVehicle: perTrip / tripMinutes,
        vehicles: Math.ceil((perMinute * tripMinutes) / perTrip - 1e-9),
      },
    ];
  });
}
