packer {
  required_plugins {
    amazon = {
      version = ">= 1.2.8"
      source  = "github.com/hashicorp/amazon"
    }
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "instance_type" {
  type    = string
  default = "g5.2xlarge" # Includes NVIDIA A10G GPU for hardware encoding/CUDA
}

variable "packer_source_cidr" {
  type        = string
  description = "Public IPv4 CIDR of the Packer builder host, for example 203.0.113.10/32."

  validation {
    condition     = can(cidrnetmask(var.packer_source_cidr)) && tonumber(split("/", var.packer_source_cidr)[1]) >= 24
    error_message = "packer_source_cidr must be a valid IPv4 CIDR with a prefix length of /24 or narrower."
  }
}

source "amazon-ebs" "windows_11_golden" {
  ami_name      = "cloud-workspace-windows-server-2022-base-{{timestamp}}"
  instance_type = var.instance_type
  region        = var.region
  communicator  = "winrm"
  winrm_username = "Administrator"
  winrm_port     = 5985
  winrm_use_ssl  = false
  winrm_use_ntlm = true
  winrm_insecure = false

  # Never use Packer's default 0.0.0.0/0 temporary security-group source.
  temporary_security_group_source_cidrs = [var.packer_source_cidr]

  # Start from a clean Windows Server 2022 base image
  source_ami_filter {
    filters = {
      name                = "Windows_Server-2022-English-Full-Base-*"
      root-device-type    = "ebs"
      virtualization-type = "hvm"
    }
    most_recent = true
    owners      = ["amazon"]
  }

  user_data = templatefile("${path.root}/scripts/bootstrap-winrm.ps1.tmpl", {
    packer_source_cidr = var.packer_source_cidr
  })

  launch_block_device_mappings {
    device_name           = "/dev/sda1"
    volume_size           = 128
    volume_type           = "gp3"
    delete_on_termination = true
  }
}

build {
  name    = "cloud-workspace-windows-server-2022-base"
  sources = ["source.amazon-ebs.windows_11_golden"]

  # 1. Install Package Manager (Chocolatey / Winget)
  provisioner "powershell" {
    script = "./scripts/01-install-package-managers.ps1"
  }

  # 2. Install Developer Toolchain (VS Code, Docker, Python, etc.)
  provisioner "powershell" {
    script = "./scripts/02-install-toolchain.ps1"
  }

  # 3. Install AI & GPU drivers (CUDA, cuDNN)
  provisioner "powershell" {
    script = "./scripts/03-install-gpu-drivers.ps1"
  }

  # 4. Optimize OS for low-latency streaming
  provisioner "powershell" {
    script = "./scripts/04-optimize-os.ps1"
  }

  # 5. Close the temporary Packer WinRM firewall path, then generalize the image.
  provisioner "powershell" {
    inline = [
      "Remove-NetFirewallRule -Name 'Cloud107-Packer-WinRM' -ErrorAction SilentlyContinue",
      "$p = Start-Process -FilePath 'C:\\Windows\\System32\\Sysprep\\sysprep.exe' -ArgumentList '/generalize /oobe /quit /quiet' -Wait -PassThru",
      "if ($p.ExitCode -ne 0) { throw ('Sysprep failed with exit code ' + $p.ExitCode) }"
    ]
  }
}
