cmake_minimum_required(VERSION 4.0)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)
find_package(cmake-fetch REQUIRED PATHS node_modules/cmake-fetch)

project(bare_hold_touch_android C CXX)

fetch_package("github:holepunchto/libjstl#37ceb9aa34c2592bbcd29d400a953f774dd45f12")
fetch_package("github:holepunchto/libjnitl#cff5285164e76b19aa572a5caabdfccbf9cbbfb2")

add_bare_module(bare_hold_touch_android)

target_sources(
  ${bare_hold_touch_android}
  PRIVATE
    binding.cc
)

target_include_directories(
  ${bare_hold_touch_android}
  PRIVATE
    node_modules/bare-jni-registry/lib
)

target_link_libraries(
  ${bare_hold_touch_android}
  PUBLIC
    jstl
    jnitl
)

set_target_properties(
  ${bare_hold_touch_android}
  PROPERTIES
  C_STANDARD 11
  CXX_STANDARD 20
  CXX_SCAN_FOR_MODULES OFF
  POSITION_INDEPENDENT_CODE ON
)
