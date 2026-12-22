# Product logos

```mermaid
graph LR
subgraph host[Ubuntu host d3f:Server]
    web[nginx d3f:WebServer]
    api[Python API on Docker d3f:ServiceApplication]
    db[(MySQL primary d3f:DatabaseServer)]
end
cache[redis cache d3f:Server]
legacy[Oracle on Windows with Java d3f:Server]
web -->|d3f:accesses| api
api -->|d3f:reads| db
api -->|d3f:accesses| cache
api -->|d3f:accesses| legacy
```
