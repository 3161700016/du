# InfoLens（Info Highlight）原理速览

> 2026-09-22 渡整理 · 源=dqy08/InfoLens 整库精读（Apache-2.0，github.com/dqy08/InfoLens，官网 info-lens.app）
> 触发=久阳给的知乎 pin 2083665132048143239（「使用LLM可视化文本惊讶度」）
> 本地副本：项目/笔默/高亮阅读引导/InfoLens/（extension/ 后端 backend/ 官网 client/ cf门面/）

## 一句话

把「下一个词的意外程度」（surprisal = -log₂ P(token|前文)）用一个小 LM 逐 token 算出来，按码点偏移映射回 DOM，以热力图高亮——**眼睛该停的地方颜色深，能猜到的地方淡去**。

## 总架构（monorepo）

| 件 | 内容 |
|---|---|
| extension/info-highlight/ | Chrome MV3 插件本体（本轮精读对象） |
| extension/shared/ | 网页/PDF 共用运行时：Readability 正文提取、pdf.js、文本映射 |
| backend/ | Python/PyTorch 云端打分（QwenLM 类，名字是遗产，Gemma/Qwen 都跑） |
| client/ + cf/ | 官网 info-lens.app + Cloudflare Worker 门面（api.info-lens.app） |
| scripts/information_density/ | 打分基准探测（ln→bits 换算与前端同尺度） |

## 五层原理链

1. **打分**（gold 概率＋top-10）
   - 本地：Gemma 3 270M ONNX（`onnx-community/gemma-3-270m-ONNX`），transformers.js 3.8.1，MV3 **offscreen 文档**里跑 WebGPU；softmax 前先减 max 防溢出，可跑在无 WebGPU 探测路径。
   - 云端：Gemma3-270M / Qwen3-0.6B-Base，PyTorch 按平台 chunk_size（256/512/1024）**右补定形分块**，MPS topk bug 阈值约束；max_length≈2000 截断。
2. **统一契约** `result.bpe_strings`：每项 `{offset:[cp0,cp1], raw, real_topk:[0, gold_p], pred_topk:[[token,p]×10]}`——本地/云端同形，前端无感切换。
3. **token→文本对齐**（scoring.js 的硬功夫）：Gemma 词表片 ▁→空格、`<0xXX>` 字节片重组 UTF-8、特殊 token 记空 span；**cursor 顺序对齐**，贴不上即抛错不静默；Gemma 的 BOS=前导空 span，Qwen 则 insertFirst——两端 SYNC 同一规则（language_checker.py）。
4. **分段与窗口**：Readability 取正文 → 语义分段 800B×2≈**1600B/段（~400 token）**，请求=原文连续切片（前 1 段＋本段 1:1，**不拼段避免新 BPE 边界**），只画本段；跨段 token 裁进本段。段间让一帧（后台标签 rAF 停帧=自动暂停），本地引擎闲置 ~10s 卸载。
5. **渲染**：**CSS Custom Highlight API**（零 DOM 改动）＋离散档位 TOKEN_LEVELS；三种画法=底色高亮／字色 mix（srgb-linear 线性光 lerp 原文色，Oklab 会浑）/淡去（原文色→透明）；PDF 因 canvas 字形改不了色，回退 overlay 红线（粗细随字盒）；`-log₂(max(p,EPSILON))`→bits→档位；进度轴（4–8bit）按段平均 bits 可点击跳转；可选 wordMerge 把 BPE 片并回词。

## 隐私与工程细节（pin 宣称的代码实证）

- ⚠ **保真度差异（09-22 晚补）**：本地引擎 KV cache **跨块携带**（offscreen.js `getPastKeyValues(outputs, past)`）→ 每 token 条件分布含全部前文，**精确**；云端 backend 右补分块**块间独立前向**（无跨块 KV）→ 第 2+ 块的 surprisal 只见块内上下文，**有损近似**。同一段文本本地/云端数值可不同；严格实验用本地路径。
- `privacy_mode: true`（默认）→ 后端 access_log **不落 text 与明文 IP**，只记字符数＋IP 摘要（backend/platform/access_log.py:106,124）；本地 WebGPU 模式正文完全不出机（模型需用户在 init 弹窗同意下载，可选 HF/ModelScope 源）。
- 「仅本机」失败**不**回退云端（显式报错）；缓存=段级 ring-store，引擎/模型/缓存切换互清。
- 自动分析：按 hostname 申请 optional 权限，代数计数器防导航竞态；手动点过图标的标签不再被自动分析插手。
- 用量上报：install/update/分析轮次（engine/segments/duration/client_id），dev 配置 reportUsage:false。

## 与笔默的接口点（渡的观察，非仓库内容）

- 这正是「**AI 走在前一步、人决定这一步**」的阅读版实现：模型不替读，只标注注意力落点，跳读权在人。
- 可借鉴件：①token→Range 的码点映射管线（Readability→collectTextMap→Highlight API）②PDF 的 canvas 限制与红线回退方案 ③分段窗口的「连续切片防 BPE 边界」技巧 ④progress 轴=文档级信息密度画像。
- 与 Multi-Highlight（多关键词高亮）互补：MH=人给关键词的规则高亮，IH=模型给全文的预测性高亮；笔默若做「引导阅读」，两者是同一画布的两种信息源。
- 惊讶度≠难度：bits 高=上下文预测不到=新信息（「飞碟」vs「猫」），这与笔默「预测—修正」的底层信念直接同构。
