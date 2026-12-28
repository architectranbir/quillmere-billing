# syntax=docker/dockerfile:1
# One file for all eight services. The image starts with the name of the service, for example: BillingApi.dll
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /repo
COPY global.json Directory.*.props Quillmere.slnx ./
COPY src src
COPY knowledge knowledge
COPY tests/UnitTests tests/UnitTests
RUN dotnet restore Quillmere.slnx \
 && dotnet run --project tests/UnitTests -c Release \
 && for s in WebBff BillingApi RulesService WorkflowWorker SyncWorker SapGatewayWorker AgentHost MonitorScheduler; do \
      dotnet publish src/$s/$s.csproj -c Release --no-restore -p:UseAppHost=false -o /out/$s || exit 1; done

FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web .
RUN npm run build

# No shell and no package manager. Runs as a user without rights.
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra AS service
ARG SERVICE
WORKDIR /app
COPY --from=build /out/${SERVICE} .
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet"]

FROM service AS service-with-web
COPY --from=web /web/dist wwwroot
