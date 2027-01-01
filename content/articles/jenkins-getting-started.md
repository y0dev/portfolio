---
title: "Basics of Jenkins"
slug: jenkins-getting-started
type: article
date: "2023-02-02"
description: "Learn the basics of Jenkins, an open source automation server for continuous integration and continuous delivery. Get up and running quickly and easily."
tags: ["Technology", "Jenkins", "CI/CD"]
image:
  name: images/icons/jenkins.png
  alt: "jenkins-image"
style: plain
---

## Creating a Jenkinsfile

![jenkins](https://www.jenkins.io/images/logo-title-opengraph.png)

*Jenkins Image from Jenkins Website*

When creating a Jenkinsfile the necessary fields must are: pipeline, agent, stages. "pipeline" is always needed and is at the top-level. From here we have the "agent" which describes where to execute (default would be set to any). Then we have stages which describes where the works happens, and within "stages" you define "stage" that will have parameters such as: ("init"), ("build"), ("test"), and ("deploy").

Another field that may be added and this is added after "stages". This is "post" and what this does is execute some logic after all stages have executed. The conditions that are within the "post" section are: always, success, failure. Always will always execute whether the script failed or not. Examples of this are sending emails out to the team after a build.

## Adding Environmental Variables

In order to add environmental variables to your file, before "stages" you need to add "environment" into your pipeline.

```groovy
pipeline {
	agent any
	environment {
		EXAMPLE_VAR = 'Something'
	}
	...
}
```

## Adding Build Tools for Project

```groovy
pipeline {
	agent any
	tools  {
		nodejs 'NodeJS'
	}
	...
}
```

## Building Jenkinsfile

After this you would then go to Jenkins localhost webpage and create a new job. Depending on the version of Jenkins you have downloaded this menu may be different. What you should see is a text field and beneath a list of types of projects you can create. The projects are Freestyle project, Pipeline, Multi-configuration project, Folder, GitHub Organization, and Multibranch Pipeline. For my example I am using Multibranch Pipeline.

Within the General Tab, scroll down to Branch Sources and add the link to the Git project repository and add the correct credentials. You can determine what branches you want to build by selecting the next drop-down. Click build and you should now be presented with a new page that displays the pipeline output/log.

## Final Results

```groovy
def gv
pipeline {
	agent any
	parameters {
		choice(name: 'VERSION', choices: ['1.1.0', '1.2.0', '1.3.0'], description: '')
		booleanParam(name: 'executeTests', defaultValue: true, description: '')
	}
	stages {
		stage ("init") {
			steps {
				script {
					gv = load "script.groovy"
				}
			}
		}
		stage ("build") {
			steps {
				script {
					gv.buildApp()
				}
			}
		}
		stage ("test") {
			when {
				expression {
					params.executeTests
				}
			}
			steps {
				script {
					gv.testApp()
				}
			}
		}
		stage ("deploy") {
			steps {
				script {
					gv.deployApp()
				}
			}
		}
	}
}
```
