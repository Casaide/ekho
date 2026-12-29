cmake_minimum_required(VERSION 4.0)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)

project(bare_voice_darwin C OBJC)

add_bare_module(bare_voice_darwin)

target_sources(
  ${bare_voice_darwin}
  PRIVATE
    binding.m
)

target_link_libraries(
  ${bare_voice_darwin}
  PRIVATE
    "-framework Foundation"
    "-framework AVFoundation"
)

target_compile_options(
  ${bare_voice_darwin}
  PRIVATE
    -fobjc-arc
)
