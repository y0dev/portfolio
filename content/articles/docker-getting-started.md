---
title: "Getting Started with Docker"
slug: docker-getting-started
type: article
date: "2022-11-05"
description: "Learn how to get started with Docker with this helpful article! It covers the basics of installation and usage, and provides tips for creating and running containers."
tags: ["Technology", "Docker"]
image:
  name: images/icons/docker.png
  alt: "docker-image"
style: plain
---

## Initial Steps to Running Docker

![docker](https://www.ondat.io/hubfs/Docker.png)

*Docker @ Resource from Docker Website*

The lightweight development platform that we should all use as developers is Docker. What is Docker? Well, Docker is a software platform for building applications based on containers. Containers are small and lightweight execution environments that make shared use of the operating system kernel but otherwise run in isolation from one another. What is the difference between an image and a container? An image is a portable, read-only, executable file containing the instructions for creating a container. This image gets created using a dockerfile. What is also included in these instructions are operating system, languages, environmental variables, file locations, network ports, and any other components it needs to run.

If you have installed docker on your pc or mac. The steps to run a docker container are as follows:

1. Create a docker
2. Build docker image " docker build -t `image` . "
3. Run the docker container " docker run --name `container_name image` "
4. Stop container "docker stop `container_name` "
5. List running containers "docker ps -a "

Creating a dockerfile and building and running it. Here's an example of a basic dockerfile

```docker
# Parent Image: Software and version
FROM  python:3
WORKDIR  /Users/user_directory/docker/textblob 
COPY  requirements.txt ./ 
RUN  pip install --no-cache-dir -r requirements.txt
# First dot is relative file path where dockerfile resides
# Second dot is the root directory
COPY  . .
CMD  [ "python ", "./main.py "  ]
```
