---
title: "prometheus过滤指标数据"
description: "用 prometheus 的 metric_relabel_configs 对比 drop 和 keep 两种写法，过滤或只保留指定的指标。"
pubDatetime: 2020-07-03T12:12:05+08:00
tags: ["prometheus", "可观测性"]
---
## prometheus配置文件如下

示例中的 `192.0.2.10` 请换成容器能访问的宿主机地址。运行 docker 命令前，先进入配置文件所在目录。

```
global:
  scrape_interval:     60s
  evaluation_interval: 15s

scrape_configs:
  - job_name: 'demo-prometheus'
    scrape_interval: 3s

    metric_relabel_configs:
    - action: drop
      source_labels:
      - __name__
      regex: go_info

    - action: drop
      source_labels:
      - __name__
      regex: go_gc_duration_seconds

    static_configs:
    - targets: ['192.0.2.10:9090']

```

## 启动prometheus

```
$ docker run --rm -p 9090:9090 -v "$PWD/prometheus-filter-metrics.yml":/etc/prometheus/prometheus.yml prom/prometheus --web.enable-lifecycle --config.file=/etc/prometheus/prometheus.yml
```

打开prometheus ui: `http://localhost:9090/graph` 查看指标数据，可以看到go_info和go_gc_duration_seconds指标数据都不存在。通过配置metric_relabel_configs可以将匹配的指标数据丢弃。

当然，通过配置keep action可以保留匹配的指标数据，使用以下配置文件可以实现仅收集go_info和go_gc_duration_seconds指标数据：

```
global:
  scrape_interval:     60s
  evaluation_interval: 15s

scrape_configs:
  - job_name: 'demo-prometheus'
    scrape_interval: 3s

    metric_relabel_configs:
    - action: keep
      source_labels:
      - __name__
      regex: go_info|go_gc_duration_seconds

    static_configs:
    - targets: ['192.0.2.10:9090']

```
