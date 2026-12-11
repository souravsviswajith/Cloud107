import { VmInstance } from '../types';
import { Desktop } from './launch/Desktop';

export function DesktopRenderer({ vm }: { vm?: VmInstance }) {
  void vm;
  return <Desktop />;
}
