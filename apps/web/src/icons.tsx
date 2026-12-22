import {
  Anvil,
  Atom,
  Zap,
  Blend,
  Box,
  Cloud,
  Combine,
  Cpu,
  Droplet,
  Factory,
  Flame,
  FlaskConical,
  Hammer,
  Package,
  Recycle,
  Repeat2,
  type LucideIcon,
} from 'lucide-react';
import { GameImage } from './game-image';

export type Form = 'solid' | 'liquid' | 'gas';
const forms: Record<Form, LucideIcon> = { solid: Box, liquid: Droplet, gas: Cloud };
const machines: Record<string, LucideIcon> = {
  Build_SmelterMk1_C: Flame,
  Build_FoundryMk1_C: Anvil,
  Build_ConstructorMk1_C: Hammer,
  Build_AssemblerMk1_C: Combine,
  Build_ManufacturerMk1_C: Factory,
  Build_OilRefinery_C: FlaskConical,
  Build_Packager_C: Package,
  Build_Blender_C: Blend,
  Build_HadronCollider_C: Atom,
  Build_Converter_C: Repeat2,
  Build_QuantumEncoder_C: Cpu,
  Build_GeneratorCoal_C: Zap,
  Build_GeneratorFuel_C: Zap,
  Build_GeneratorNuclear_C: Zap,
  Build_GeneratorBiomass_Automated_C: Zap,
};

const pictureSize = (iconSize: number) => Math.round(iconSize * 1.7);

export function GitHubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function MachineIcon({ buildingId, size = 20 }: { buildingId: string; size?: number }) {
  const Icon = machines[buildingId] ?? Factory;
  return <GameImage id={buildingId} size={pictureSize(size)} fallback={<Icon size={size} aria-hidden="true" />} />;
}

export function ItemIcon({
  id,
  form,
  surplus = false,
  size = 20,
}: {
  id: string;
  form: Form;
  surplus?: boolean;
  size?: number;
}) {
  const Icon = surplus ? Recycle : forms[form];
  return <GameImage id={id} size={pictureSize(size)} fallback={<Icon size={size} aria-hidden="true" />} />;
}
