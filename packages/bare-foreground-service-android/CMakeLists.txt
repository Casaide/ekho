cmake_minimum_required(VERSION 4.0)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)
find_package(cmake-fetch REQUIRED PATHS node_modules/cmake-fetch)
find_package(cmake-android REQUIRED PATHS node_modules/cmake-android)

project(bare_foreground_service_android C CXX)

use_java()

fetch_package("github:holepunchto/libjstl#37ceb9aa34c2592bbcd29d400a953f774dd45f12")
fetch_package("github:holepunchto/libjnitl#cff5285164e76b19aa572a5caabdfccbf9cbbfb2")

add_bare_module(bare_foreground_service_android)

target_sources(
  ${bare_foreground_service_android}
  PRIVATE
    binding.cc
)

target_link_libraries(
  ${bare_foreground_service_android}
  PUBLIC
    jstl
    jnitl
)

set_target_properties(
  ${bare_foreground_service_android}
  PROPERTIES
  C_STANDARD 11
  CXX_STANDARD 20
  CXX_SCAN_FOR_MODULES OFF
  POSITION_INDEPENDENT_CODE ON
)

find_android_jar(android_jar)

set(CMAKE_JAVA_COMPILE_FLAGS --release 17)

bare_target(target)
bare_module_target("." _module NAME _name)

add_dex(
  bare_foreground_service_android_classes
  SOURCES
    android/ServiceBridge.java
    android/LastExit.java
    android/CheckReceiver.java
    android/KeepAliveService.java
    android/RestartReceiver.java
    android/EdgeToEdge.java
    android/ListenService.java
    android/ListenAlarm.java
    android/Relay.java
    android/WebSocket.java
    android/Nip44.java
    android/Letters.java
    android/Opened.java
    android/Sealed.java
    android/Told.java
    android/Chat.java
  INCLUDE_JARS
    ${android_jar}
)

install(
  FILES
    $<TARGET_PROPERTY:bare_foreground_service_android_classes,DEX_FILE>
  DESTINATION ${target}/${_name}
)
