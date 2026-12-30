---
title: "ansible saas tips"
description: "整理 ansible saas 集群的创建、查询、登录和删除命令，以及开启和关闭 waf 日志的方法。"
pubDatetime: 2024-06-16T00:12:05+08:00
tags: ["ansible", "自动化", "最佳实践"]
---
### 创建集群

```
ansible-saas customer create -b new-br
```

### rosa删除集群

```
rosa delete cluster -c "$CLUSTER_NAME" --best-effort
```

### 登录集群

```
ansible-saas cluster login cluster_name
```

### 获取集群

```
ansible-saas customer list
```

### 删除集群

```
ansible-saas customer delete SUBSCRIPTION_ID

or

ansible-saas cluster list --tracer-id TRACER_ID
ansible-saas cluster delete INVENTORY_ID
ansible-saas customer delete -f SUBSCRIPTION_ID
```

### 获取权限

将 `ROLE_ARN` 设为已获授权的角色 ARN。以下命令的输出含临时凭据，请勿保存到日志或提交到 git。

```
aws sts assume-role --role-arn "$ROLE_ARN" --role-session-name demo-session

export AWS_ACCESS_KEY_ID=RoleAccessKeyID
export AWS_SECRET_ACCESS_KEY=RoleSecretKey
export AWS_SESSION_TOKEN=RoleSessionToken
```

### 获取waf logging的policy

```
aws logs describe-resource-policies
aws logs delete-resource-policy --policy-name NAME
```

### waf启用和禁用日志

```
aws wafv2 put-logging-configuration --logging-configuration ResourceArn={{ waf_acl_arn }},LogDestinationConfigs={{ log_group_arn }}
aws wafv2 delete-logging-configuration --resource-arn {{ waf_acl_arn }}
```

### 获取权限

```
cd aws-automation/
python3 -m venv .venv
source .venv/bin/activate
lkinit
python3 aws-saml.py
aws --profile saml sts get-caller-identity
INSTANCE_NAME=example-instance AWS_REGION=us-east-1 make login-to-instance
aws s3 ls --profile saml
```
