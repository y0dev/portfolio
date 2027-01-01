---
title: "Setting Up Web Application on NAS"
slug: docker_net_app_notes
type: note
date: "May 8, 2025"
description: "Here's the complete recall note now with Networking Tips for Docker containers, including linking containers and accessing them from other devices on your network."
tags: ["Template", "Info", "Beginner"]
image:
  name: images/icons/nas.png
  alt: "image-title"
---

- *Date:*\* 05/08/2025

---

## **Steps to Deploy:**

1️⃣ **Login to the NAS**

- Use SSH to access the NAS:

  ```bash
  ssh username@nas_ip
  ```

2️⃣ **Build the Docker Container**

- Navigate to the app's directory on the NAS:

  ```bash
  cd /path/to/your/app
  ```

- Build the Docker image:

  ```bash
  docker build -t myapp-image .
  ```

3️⃣ **Start the Docker Container**

- Run the container and expose the necessary ports:

  ```bash
  docker run -d --name myapp-container -p 8080:8080 myapp-image
  ```

4️⃣ **Expose the Port in the Docker Network**

- Verify that the port **8080** is mapped and accessible inside the NAS:

  ```bash
  docker port myapp-container
  ```

- Check connectivity from NAS to the Docker container:

  ```bash
  curl http://localhost:8080
  ```

5️⃣ **Configure the Web Server Application on the NAS** In Web Portal Settings, select configure new settings

- Open the Web Server App interface on your NAS.

- Add a Reverse Proxy or Port Forwarding entry:

  - Source Port: 8080
  - Destination IP: `localhost` or the Docker container IP
  - Destination Port: 8080

- Ensure the web server points correctly to the Docker container.

---

## Quick Commands Reference

- Login to NAS: `ssh username@nas_ip`
- Build Docker Image: `docker build -t myapp-image .`
- Run Docker Container: `docker run -d --name myapp-container -p 8080:8080 myapp-image`
- Check Docker Ports: `docker port myapp-container`
- Test Port Access: `curl http://localhost:8080`

---

## Checklist Before Deployment

- <strong> </strong> Dockerfile configured properly
- <strong> </strong> Port mapped correctly in Docker
- <strong> </strong> NAS Web Server App proxy configured
- <strong> </strong> Test connection from NAS web server to container

---

## 🚩 Troubleshooting Tips

| Problem | Possible Cause | Solution |
| --- | --- | --- |
| Cannot access the app from the NAS | Port mapping issue or firewall restriction | Check Docker port mapping: `docker port myapp-container` and NAS firewall settings. |
| `curl http://localhost:8080` fails | Container not running or wrong port | Run `docker ps` to check the container status. Make sure it exposes 8080. |
| Web server not reaching the container | Incorrect IP or reverse proxy settings | Use Docker IP with `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' myapp-container`. |
| Docker container exits unexpectedly | Crash inside the app or bad Dockerfile | Run `docker logs myapp-container` to view error messages. |
| Port already in use | Conflict with another service | Find the process with `sudo lsof -i :8080` and kill if necessary. |
| Changes not visible after redeploy | Old image still running | Stop and remove old container: `docker rm -f myapp-container`, then restart. |
| Network bridge issues | Docker network misconfiguration | Restart Docker networking: `sudo systemctl restart docker`. |

---

## 🔄 Common Docker Commands

| Command | Description |
| --- | --- |
| `docker ps` | List all running containers |
| `docker ps -a` | List all containers (running and stopped) |
| `docker images` | List all Docker images |
| <code>docker logs <container-name></container-name></code> | View logs for a specific container |
| <code>docker stop <container-name></container-name></code> | Stop a running container |
| <code>docker start <container-name></container-name></code> | Start a stopped container |
| <code>docker restart <container-name></container-name></code> | Restart a running container |
| <code>docker rm <container-name></container-name></code> | Remove a stopped container |
| <code>docker rmi <image-name></image-name></code> | Remove a Docker image |
| <code>docker exec -it <container-name> bash</container-name></code> | Access the container's shell for debugging |
| <code>docker inspect <container-name></container-name></code> | View detailed information about a container |
| `docker network ls` | List all Docker networks |
| <code>docker network inspect <network-name></network-name></code> | Inspect a Docker network |
| `docker system prune` | Remove all stopped containers, unused networks, and dangling images |
| `docker volume ls` | List all Docker volumes |
| `docker volume prune` | Remove unused Docker volumes |

---

## 🌐 Networking Tips for Docker Containers

## 1️⃣ Accessing Container from Another Device on the Network

- If you want to access the container from another device, use the NAS IP address and the exposed port:

  ```bash
  http://nas_ip:8080
  ```

- Ensure your NAS firewall allows the port (e.g., 8080).

## 2️⃣ Linking Containers Together (Legacy Method)

- To link containers during `docker run`:

  ```bash
  docker run --name container1 --link container2:alias_name -d myapp-image
  ```

- Inside `container1`, you can access `container2` by the hostname `alias_name`.

## 3️⃣ Docker Networks (Preferred Method)

- Create a Docker network:

  ```bash
  docker network create myapp-network
  ```

- Run containers on the same network:

  ```bash
  docker run --network myapp-network --name backend -d backend-image
  docker run --network myapp-network --name frontend -d frontend-image
  ```

- Containers can communicate using container names:

  ```bash
  curl http://backend:8080
  ```

## 4️⃣ Bridge vs Host Network Modes

- Bridge Mode (default): Isolated networking, port mappings required.

- Host Mode: Directly uses the host's network stack. Run with:

  ```bash
  docker run --network host -d myapp-image
  ```
