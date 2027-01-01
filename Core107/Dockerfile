FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src

COPY Core107/Core107.csproj ./Core107/
RUN dotnet restore ./Core107/Core107.csproj

COPY Core107/ ./Core107/
RUN dotnet publish ./Core107/Core107.csproj --configuration Release --no-restore --output /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/publish ./

ENV C107_PLANNER_BIND=http://0.0.0.0:5107
EXPOSE 5107

USER $APP_UID

ENTRYPOINT ["dotnet", "Core107.dll"]
