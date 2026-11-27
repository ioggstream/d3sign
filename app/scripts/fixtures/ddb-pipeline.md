# DynamoDB stream pipeline

Target: \[DynamoDB: table → stream\] → pipes → \[VPC: ECS tasks\], left to right.

```mermaid
graph LR

subgraph ddb[DynamoDB d3f:Cloud-basedDatabaseApplication]
  conv["Conversation and Bot table d3f:Database"]
  stream["Conversation table stream d3f:EventLog"]
end

pipeEmbed["EventBridge Pipe embedding d3f:ServiceApplication"]
pipeEval["EventBridge Pipe evaluation d3f:ServiceApplication"]

subgraph vpc[bcloud VPC private subnets d3f:IntranetNetwork]
  embed["Embedding ECS task d3f:ContainerProcess"]
  evalLab["Evaluation lab ECS task d3f:ContainerProcess"]
end

%% stream INSERT/MODIFY -> Pipe -> ECS RunTask
conv -->|d3f:produces| stream
pipeEmbed -.-o|d3f:reads| stream
pipeEval -.-o|d3f:reads| stream
pipeEmbed -->|d3f:invokes| embed
pipeEval -->|d3f:invokes| evalLab
```
