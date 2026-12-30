---
title: "aws waf tips"
description: "使用 aws cli 创建、查询和删除 waf web acl，记录相关的权限配置命令。"
pubDatetime: 2024-06-16T00:12:05+08:00
tags: ["aws", "最佳实践"]
---
### 创建acl

```
aws wafv2 create-web-acl \
  --name ${CLUSTER_NAME}-waf \
  --region ${REGION} \
  --default-action Allow={} \
  --scope REGIONAL \
  --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=${CLUSTER_NAME}-waf-metrics \
  --rules file://${SCRATCH}/waf-rules.json \
  --query 'Summary.ARN' \
  --output text
```

### 删除acl

```
aws wafv2 delete-web-acl --name ${CLUSTER_NAME}-waf --scope REGIONAL --lock-token TOKEN --id ID
```

### 获取acl

```
aws wafv2 get-web-acl --name ${CLUSTER_NAME}-waf --scope REGIONAL --id ID
```

### 获取权限

将 `ROLE_ARN` 设为已获授权的角色 ARN。以下命令的输出含临时凭据，请勿保存到日志或提交到 git。

```
aws sts assume-role --role-arn "$ROLE_ARN" --role-session-name demo-session

export AWS_ACCESS_KEY_ID=RoleAccessKeyID
export AWS_SECRET_ACCESS_KEY=RoleSecretKey
export AWS_SESSION_TOKEN=RoleSessionToken
```
