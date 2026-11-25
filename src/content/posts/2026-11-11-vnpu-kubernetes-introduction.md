---
title: "一张 npu 如何多人使用？从零理解 vnpu 和 kubernetes 验证"
description: "从一张昇腾 910b4 出发，用简单例子理解 vnpu 的用途、切分模板、kubernetes 资源配置与验证步骤。"
pubDatetime: 2026-11-11T12:00:00+08:00
tags: ["kubernetes", "ai", "学习笔记"]
---

假设团队只有一张 npu。小王想运行一个文本向量模型，小李也想跑一个小模型。两个模型各自需要的资源不多，但如果平台规定“一个任务独占一整张卡”，小王先拿到卡以后，小李就只能等待。

有没有办法让他们各用一部分资源，同时运行？这就是 vnpu 想要解决的问题之一。

这篇文章从一张昇腾 910b4 出发，解释 vnpu 是什么、为什么需要它，以及如何让 kubernetes 识别和验证虚拟设备。

**先说清楚案例范围：**本文依据一次只读查询整理。设备已经报告支持的模板，但文中的切分、pod 和计算步骤**尚未在该设备上完成实际验证**。不同服务器、驱动和插件支持的模板及配置可能不同，文中的命令和资源名称是帮助理解的示例，不能不核对就直接在生产环境执行。

## 一张卡，为什么还要切分？

npu 可以理解为专门加速神经网络计算的处理器。运行模型时，任务既需要计算资源，也需要显存存放模型和数据。

整卡分配很直接：一个任务申请一张卡，其他任务等待。但当任务只需要卡的一小部分资源时，剩余资源可能闲着。

vnpu 是把一张物理 npu 的资源按设备支持的方式划分成虚拟实例，让不同任务分别申请。可以把它想成把大会议室分隔成几间小会议室：每个团队申请一间，不必占用整个大厅。

这个比喻有边界：分隔后的计算能力、显存大小和隔离效果取决于硬件、驱动、模板及实际实现。**一张卡切成四份，不代表每个任务都能获得原来整卡的性能。**模型放不进切片显存，或者任务需要更多算力时，仍应考虑更大规格或整卡。

## 先认识几个名字

| 名称 | 通俗解释 |
| --- | --- |
| 物理 npu | 真正安装在机器里的设备 |
| vnpu | 从物理 npu 的资源中划分出的虚拟实例 |
| aicore | npu 中负责主要计算的资源，可粗略理解为计算单元 |
| aicpu | 用于处理部分辅助任务的资源，不等同于服务器的普通 cpu 核 |
| 显存 | 设备上供模型和计算使用的内存 |
| 模板 | 厂商定义的一组切分规格，例如多少计算资源和多少显存 |

可以把模板理解成餐厅里的套餐：先有明确的规格，再选择适合自己任务的那一份；不能把模板名里的数字随意组合。

## 910b4 能切出什么规格？

案例设备是一张昇腾 910b4。只读查询时，工具报告总计 20 个 aicore、32 GB 显存，当前没有 vnpu 实例。设备同时列出了以下模板：

| 模板 | aicore | 显存 | aicpu |
| --- | ---: | ---: | ---: |
| `vir05_1c_8g` | 5 | 8 GB | 1 |
| `vir10_3c_16g` | 10 | 16 GB | 3 |
| `vir10_4c_16g_m` | 10 | 16 GB | 4 |
| `vir10_3c_16g_nm` | 10 | 16 GB | 3 |

以 `vir05_1c_8g` 为例，可以把它读成：一个虚拟实例使用 5 个 aicore、1 个 aicpu 和 8 GB 显存。其他资源及模板之间能否组合，仍要看具体设备和厂商文档。

假设想创建两个这样的实例，从模板数字看会涉及 10 个 aicore 和 16 GB 显存；这只是资源需求示例，**不是对本机一定能成功创建两个实例的结论**。实际是否支持，还需要核对空闲资源、设备型号、驱动和调度组件版本，并进行现场验证。[昇腾模板说明](https://github.com/Ascend/mind-cluster/blob/master/docs/zh/scheduling/04_usage/02_virtual_instance/00_virtual_instance_with_hdk/03_virtualization_templates.md)

## 静态切分和动态切分有什么区别？

常见思路有两种：

- **静态切分**：管理员先按模板创建 vnpu，再让任务申请已有的虚拟实例。规格相对固定，容易观察资源上报与分配过程。
- **动态切分**：调度组件在接到任务请求后，按支持的规则创建、分配和回收虚拟实例。使用前要核实设备、驱动与组件是否支持对应模式。

可以把静态切分理解成提前摆好几张桌子；动态切分则是有人预订时再按规则安排桌子。两种方式的组件要求和资源配置并不相同，不能把一套参数直接混用。[昇腾虚拟化实例说明](https://www.hiascend.com/doc_center/source/en/mindcluster/730/clustersched/schedulingug/cpaug_0011.html)

下面以**静态切分**解释 kubernetes 验证流程，因为它便于看清每一步发生了什么。

## kubernetes 怎么知道有 vnpu？

光在服务器上创建虚拟实例还不够。kubernetes 还需要知道有哪些设备、哪些健康、哪些可以分配给 pod。

```text
物理 npu
   ↓ 按设备支持的模板划分
vnpu 实例
   ↓ device plugin 发现并上报
kubernetes 节点上的扩展资源
   ↓ pod 申请资源
容器获得设备并执行计算
```

这里有几个角色：

- **device plugin**：发现设备、报告健康状态，并将资源暴露给 kubernetes。
- **调度器**：根据 pod 的资源请求，选择满足条件的节点。可以使用 kubernetes 默认调度器，实际是否需要 volcano 取决于方案和组件配置。
- **容器运行时及 runtimeclass**：负责启动容器，并按现场配置接入设备。`runtimeClassName` 的名称不是固定值，要以集群实际配置为准。
- **业务镜像**：容器里还需要与设备及驱动兼容的框架和运行库；仅把设备分配给 pod，并不代表模型就一定可以运行。

例如，平台可能把虚拟实例发布成类似 `huawei.com/Ascend910-5c.1cpu.8g` 的扩展资源。**这只是文档中的资源命名示例**：是否使用这个名称，要看当前设备插件实际给节点上报了什么。[昇腾静态 vnpu 调度说明](https://github.com/Ascend/mind-cluster/blob/master/docs/zh/scheduling/04_usage/02_virtual_instance/00_virtual_instance_with_hdk/04_static_vnpu_scheduling/02_mounting_vnpu_static.md)

## 第一步：先只读检查

切分之前，先确认硬件是否健康、有没有任务正在使用设备：

```bash
# 查看 npu 健康状态和进程
npu-smi info

# 查看本机列出的切分模板
npu-smi info -t template-info

# 示例：查询设备 5、芯片 0 的现有虚拟实例
npu-smi info -t info-vnpu -i 5 -c 0
```

最后一条里的 `5` 和 `0` 只是示例。执行前，必须根据本机实际设备编号和芯片编号替换，不能直接照搬。

从 kubernetes 管理端查看节点和设备资源：

```bash
kubectl get nodes -o wide
kubectl describe node <npu-节点名>
kubectl get runtimeclass
```

在节点详情中关注 `Capacity` 和 `Allocatable`。如果只看到整卡资源，例如 `huawei.com/Ascend910: 1`，不能据此说集群已经有可申请的 vnpu。

**案例当时看到的是：**整卡资源为 1，设备查询到 0 个 vnpu。这个结果说明整卡已经被 kubernetes 识别，不能证明静态切分和 vnpu 任务已经通过。

## 第二步：按模板创建虚拟实例

静态切分会改变设备状态，也可能影响原有整卡任务。执行前应进入维护窗口，确认设备空闲、兼容矩阵、资源回收方案，以及设备编号和模板确实适用。

下面仅展示命令结构，不代表本案例已经执行成功：

```bash
# 会创建 vnpu；参数必须替换为现场确认的值
npu-smi set -t create-vnpu -i <设备id> -c <芯片id> -f <模板名>
```

创建后，重新查询该设备的虚拟实例，记录实际返回的实例 id、模板和状态。不要假定实例编号一定是 `100` 或 `101`。

某些静态 vnpu 方案在创建或销毁实例后需要重启 ascend device plugin，才会更新 kubernetes 的资源上报。具体影响范围和操作方式要依据现场部署方式确认，不能默认对所有节点的插件做滚动重启。[MindCluster 7.3 静态虚拟化说明](https://www.hiascend.com/doc_center/source/en/mindcluster/730/clustersched/schedulingug/cpaug_0019.html)

重新检查节点资源：

```bash
kubectl describe node <npu-节点名>
```

如果节点没有出现对应扩展资源，先检查插件日志、设备健康和组件兼容性；**不要因为创建命令返回成功，就认定 kubernetes 已经能够调度 vnpu。**

## 第三步：让 pod 申请一份资源

下面是说明结构的示例，不是可以直接应用的完整清单。镜像、节点名称、runtimeclass 和资源名都需要替换为当前环境中已验证的值：

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: vnpu-example
spec:
  # 仅示例；具体运行时名称需查当前集群
  runtimeClassName: ascend
  nodeSelector:
    kubernetes.io/hostname: <npu-节点名>
  containers:
    - name: test
      image: <已验证的-arm64-npu-测试镜像>
      resources:
        requests:
          # 必须替换为节点实际报告的资源名
          huawei.com/Ascend910-5c.1cpu.8g: 1
        limits:
          huawei.com/Ascend910-5c.1cpu.8g: 1
```

这里的 `1` 表示申请一个该规格的虚拟实例，不是申请一张完整物理卡。静态 vnpu 的每个 pod 能申请多少实例、是否支持多副本，要以现场设备和插件版本的说明为准；例如 MindCluster 7.3 的静态虚拟化文档对每个 pod 的请求数量有限制。

实际清单还需要包含可运行的测试命令、镜像拉取配置以及现场所需安全设置。上述资源名和 `runtimeClassName` 仅用于解释配置位置，不保证适用于任意集群。

## 第四步：怎么判断真的成功了？

`Running` 只说明容器启动了，不能证明它用到了 vnpu。更可靠的验证顺序是：

1. 查看 pod 是否调度到预期节点，以及事件中是否存在资源分配错误。
2. 在容器内查询设备，确认看到的是期望的虚拟实例。
3. 使用镜像中与驱动兼容的框架，执行一次小型 npu 计算并等待结果完成。
4. 如果有两个已成功创建并上报的实例，分别启动两个独立任务，观察能否并发计算以及设备分配情况。
5. 停止其中一个任务，确认资源被释放，再验证是否可以重新分配。

例如，镜像中已经安装了兼容的 pytorch 与 `torch_npu` 时，可以用类似下面的代码作为**计算思路**；具体导入方式取决于镜像版本：

```python
import torch
import torch_npu

assert torch.npu.is_available()
x = torch.ones((128, 128), device="npu")
y = x @ x
torch.npu.synchronize()
print("npu computation finished:", y.shape)
```

成功打印形状只能证明这一次小计算完成，还需要结合设备信息、pod 资源和任务释放情况判断。不要把它当作模型性能测试或多租户隔离的完整结论。

## 测试完如何恢复？

先停止并删除**本次测试创建的 pod**，确认设备没有被这些任务使用。然后，根据前面记录的设备编号和本次创建的 vnpu id，逐个销毁对应实例。

```bash
# 会销毁指定 vnpu；只能使用核实属于本次测试且已空闲的实例 id
npu-smi set -t destroy-vnpu -i <设备id> -c <芯片id> -v <vnpu-id>
```

不要批量删除不明实例，也不要为了清理测试直接重置整台机器。按实际插件版本要求更新设备上报后，回头检查：

- `npu-smi info -t info-vnpu` 中，本次实例已消失。
- 设备健康，且没有残留的测试进程。
- kubernetes 节点重新报告预期的整卡资源。
- 使用经过授权的最小整卡任务验证原有能力。

某些设备开启了 vnpu 配置恢复功能，设备重启后的行为可能受该设置影响。不要仅凭销毁命令返回成功就断言以后不会恢复；应检查现场配置，并按厂商文档确认恢复状态。[MindCluster 7.3 创建和恢复说明](https://www.hiascend.com/doc_center/source/en/mindcluster/730/clustersched/schedulingug/cpaug_0011.html)

## 常见问题

**能查到模板，为什么 pod 还是 Pending？**  
模板只是设备告诉你有哪些规格；还要检查是否真正创建了实例、插件是否报告了对应资源、pod 是否请求了正确的资源名，以及节点选择条件是否匹配。

**能看到设备，为什么模型还是启动失败？**  
设备可见只是第一步。模型显存需求、镜像架构、驱动与框架兼容性、文件权限等都可能影响运行。先用小计算验证设备，再排查模型自身。

**8 GB 的 vnpu 一定能运行 8 GB 的模型吗？**  
不一定。除了模型权重，运行过程还需要额外显存存放缓存和中间结果。应以目标模型在该设备上的实测为准，留出余量。

**静态切分的资源可以直接用于任意 ai 平台吗？**  
不一定。平台还需要识别插件上报的资源类型，让用户选择规格，并把正确的资源请求传给 pod。能在 kubernetes 手写 pod，不等于平台页面已经支持相同能力。

## 参考资料

- [MindCluster 7.3：创建虚拟实例](https://www.hiascend.com/doc_center/source/en/mindcluster/730/clustersched/schedulingug/cpaug_0011.html)
- [MindCluster 7.3：静态虚拟化调度](https://www.hiascend.com/doc_center/source/en/mindcluster/730/clustersched/schedulingug/cpaug_0019.html)
- [昇腾虚拟化模板说明](https://github.com/Ascend/mind-cluster/blob/master/docs/zh/scheduling/04_usage/02_virtual_instance/00_virtual_instance_with_hdk/03_virtualization_templates.md)
- [昇腾虚拟实例切分参考实践](https://www.hiascend.com/developer/techArticles/20251212-1)
