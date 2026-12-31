# Packer Windows Server 2022 base image

This Packer template currently builds a **Windows Server 2022 base image**, not a Windows 11 desktop image. The legacy filename is retained for compatibility; the AMI name and build metadata identify the actual base OS.

## WinRM bootstrap security

- Packer requires an explicit builder source CIDR via the packer_source_cidr variable.
- The temporary AWS security group allows WinRM only from that CIDR.
- The guest Windows Firewall applies the same source CIDR to the temporary WinRM rule.
- Basic authentication and unencrypted WSMan messages are disabled.
- The Packer communicator uses NTLMv2 message encryption over HTTP.
- The temporary firewall rule is removed in the final provisioner before Sysprep.
- Do not expose WinRM to 0.0.0.0/0.

Build example:

```powershell
packer init infra/packer/windows-11.pkr.hcl
packer fmt -check infra/packer/windows-11.pkr.hcl
packer validate -var "packer_source_cidr=YOUR_PUBLIC_IP/32" infra/packer/windows-11.pkr.hcl
packer build -var "packer_source_cidr=YOUR_PUBLIC_IP/32" infra/packer/windows-11.pkr.hcl
```

Use the public IP/CIDR of the actual Packer builder host, not the Cloud107 user. Do not use a broad CIDR.

## Toolchain and GPU provisioning status

The package-manager, developer-toolchain, and GPU provisioning scripts are intentionally fail-closed / disabled by default:

- Chocolatey bootstrap requires an operator-supplied SHA-256 digest for the exact upstream installer script.
- The large Chocolatey toolchain package list is disabled until a reviewed package lock pins exact package versions and integrity metadata.
- NVIDIA driver, CUDA, cuDNN, PyTorch, TensorFlow, and Ollama installation is disabled until official vendor URLs, SHA-256 digests, Authenticode publishers, and compatible version tuples are recorded and tested.

This means the current image is a hardened Windows Server 2022 base, not a fully provisioned developer or GPU workstation. Do not describe it as a ready-to-run GPU image until those package manifests are implemented and validated.

## Official references

- [Packer WinRM communicator](https://developer.hashicorp.com/packer/docs/communicators/winrm)
- [Amazon EBS builder](https://developer.hashicorp.com/packer/integrations/hashicorp/amazon/latest/components/builder/ebs)
- [Microsoft WinRM security](https://learn.microsoft.com/en-us/windows/win32/winrm/installation-and-configuration-for-windows-remote-management)
- [PowerShell Get-FileHash](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash)
- [PowerShell Authenticode signature](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/get-authenticodesignature)
