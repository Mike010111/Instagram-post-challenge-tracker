FROM eclipse-temurin:21-jdk AS build
WORKDIR /app

# Зависимости скачиваются отдельным слоем, чтобы не тянуть их заново при каждом изменении кода
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN chmod +x mvnw && ./mvnw -B dependency:go-offline

COPY src src
RUN ./mvnw -B package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /app/target/app.jar app.jar

# Порт берётся из переменной PORT, которую выставляет Render
EXPOSE 3000
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "app.jar"]
