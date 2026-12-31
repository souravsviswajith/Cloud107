terraform {
  required_version = ">= 1.10.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "streaming_ingress_cidr" {
  type        = string
  description = "Trusted client or relay CIDR allowed to reach the streaming UDP ports."

  validation {
    condition     = can(cidrnetmask(var.streaming_ingress_cidr)) && tonumber(split("/", var.streaming_ingress_cidr)[1]) >= 16
    error_message = "streaming_ingress_cidr must be a valid IPv4 CIDR with a prefix length of /16 or narrower; broad public ranges are not allowed."
  }
}

variable "streaming_udp_from_port" {
  type    = number
  default = 50000

  validation {
    condition     = var.streaming_udp_from_port >= 1 && var.streaming_udp_from_port <= 65535
    error_message = "streaming_udp_from_port must be between 1 and 65535."
  }
}

variable "streaming_udp_to_port" {
  type    = number
  default = 50100

  validation {
    condition     = var.streaming_udp_to_port >= var.streaming_udp_from_port && var.streaming_udp_to_port <= 65535 && (var.streaming_udp_to_port - var.streaming_udp_from_port) <= 1000
    error_message = "The streaming UDP range must be ordered, remain within 1-65535, and contain no more than 1001 ports."
  }
}

resource "aws_vpc" "cloud_workspace_vpc" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "cloud-workspace-vpc"
  }
}

resource "aws_internet_gateway" "cloud_workspace_igw" {
  vpc_id = aws_vpc.cloud_workspace_vpc.id

  tags = {
    Name = "cloud-workspace-igw"
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.cloud_workspace_vpc.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.cloud_workspace_igw.id
  }

  tags = {
    Name = "cloud-workspace-public-routes"
  }
}

resource "aws_subnet" "public_subnets" {
  count                   = 2
  vpc_id                  = aws_vpc.cloud_workspace_vpc.id
  cidr_block              = cidrsubnet(aws_vpc.cloud_workspace_vpc.cidr_block, 8, count.index)
  map_public_ip_on_launch = true

  tags = {
    Name = "cloud-workspace-public-subnet-${count.index}"
  }
}

resource "aws_route_table_association" "public" {
  count          = length(aws_subnet.public_subnets)
  subnet_id      = aws_subnet.public_subnets[count.index].id
  route_table_id = aws_route_table.public.id
}

resource "aws_security_group" "vm_sg" {
  name        = "cloud-workspace-vm-sg"
  description = "Restricted ingress and required outbound services for Cloud Emulation VMs"
  vpc_id      = aws_vpc.cloud_workspace_vpc.id

  ingress {
    description = "WebRTC media UDP from trusted client or relay CIDR"
    from_port   = var.streaming_udp_from_port
    to_port     = var.streaming_udp_to_port
    protocol    = "udp"
    cidr_blocks = [var.streaming_ingress_cidr]
  }

  egress {
    description = "HTTPS for operating-system and application updates"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "STUN/TURN media negotiation"
    from_port   = 3478
    to_port     = 3490
    protocol    = "udp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "DNS over UDP to VPC resolver"
    from_port   = 53
    to_port     = 53
    protocol    = "udp"
    cidr_blocks = [aws_vpc.cloud_workspace_vpc.cidr_block]
  }

  egress {
    description = "DNS over TCP to VPC resolver"
    from_port   = 53
    to_port     = 53
    protocol    = "tcp"
    cidr_blocks = [aws_vpc.cloud_workspace_vpc.cidr_block]
  }

  tags = {
    Name = "cloud-workspace-vm-sg"
  }
}
