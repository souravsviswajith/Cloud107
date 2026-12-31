const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKSPACE_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,99}$/;

function validateVmId(id: string): string {
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
    throw new TypeError('Invalid Hyper-V VM identifier');
  }
  return id;
}

function quotePowerShellLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export class HyperVCommandBuilder {
  static getVM(id: string): string {
    return `Get-VM -Name ${quotePowerShellLiteral(validateVmId(id))} | Select-Object State, Name, Uptime | ConvertTo-Json`;
  }

  static startVM(id: string): string {
    return `Start-VM -Name ${quotePowerShellLiteral(validateVmId(id))}`;
  }

  static stopVM(id: string): string {
    return `Stop-VM -Name ${quotePowerShellLiteral(validateVmId(id))} -Force`;
  }

  static restartVM(id: string): string {
    return `Restart-VM -Name ${quotePowerShellLiteral(validateVmId(id))} -Force`;
  }

  static suspendVM(id: string): string {
    return `Suspend-VM -Name ${quotePowerShellLiteral(validateVmId(id))}`;
  }

  static getVMMetrics(id: string): string {
    return `Measure-VM -Name ${quotePowerShellLiteral(validateVmId(id))} | Select-Object AverageProcessorUsage, AverageMemoryUsage | ConvertTo-Json`;
  }

  static createVM(id: string, name: string): string {
    validateVmId(id);
    if (typeof name !== 'string' || !WORKSPACE_NAME_PATTERN.test(name)) {
      throw new TypeError('Workspace name contains unsupported characters');
    }
    return `New-VM -Name ${quotePowerShellLiteral(id)} -Notes ${quotePowerShellLiteral(name)} -MemoryStartupBytes 2GB -BootDevice VHD`;
  }
}
