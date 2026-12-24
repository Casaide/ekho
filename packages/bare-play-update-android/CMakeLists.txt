cmake_minimum_required(VERSION 4.0)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)
find_package(cmake-fetch REQUIRED PATHS node_modules/cmake-fetch)
find_package(cmake-android REQUIRED PATHS node_modules/cmake-android)

project(bare_play_update_android C CXX)

use_java()

fetch_package("github:holepunchto/libjstl#37ceb9aa34c2592bbcd29d400a953f774dd45f12")
fetch_package("github:holepunchto/libjnitl#cff5285164e76b19aa572a5caabdfccbf9cbbfb2")

add_bare_module(bare_play_update_android)

target_sources(
  ${bare_play_update_android}
  PRIVATE
    binding.cc
)

target_link_libraries(
  ${bare_play_update_android}
  PUBLIC
    jstl
    jnitl
)

set_target_properties(
  ${bare_play_update_android}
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

# Google's in-app updates library and what it needs of Google's others, for the
# app to hold: fetched as it's built, never kept in the repository, as it's
# under Google's own terms (https://developer.android.com/guide/playcore/license).
set(maven "https://dl.google.com/dl/android/maven2/com/google/android")
set(play_jars)

function(fetch_aar name path hash)
  set(aar "${CMAKE_CURRENT_BINARY_DIR}/${name}.aar")
  set(dir "${CMAKE_CURRENT_BINARY_DIR}/${name}")
  file(DOWNLOAD "${maven}/${path}" "${aar}" EXPECTED_HASH SHA256=${hash})
  file(ARCHIVE_EXTRACT INPUT "${aar}" DESTINATION "${dir}")
  # Named apart, or javac's class path has four of one name.
  file(COPY_FILE "${dir}/classes.jar" "${CMAKE_CURRENT_BINARY_DIR}/${name}.jar")
  list(APPEND play_jars "${CMAKE_CURRENT_BINARY_DIR}/${name}.jar")
  set(play_jars "${play_jars}" PARENT_SCOPE)
endfunction()

fetch_aar(
  app-update
  play/app-update/2.1.0/app-update-2.1.0.aar
  1565e9ef014f7cb7193f0462e4d817480aff4b333fc7f7e0052bb932cc28820d
)
fetch_aar(
  core-common
  play/core-common/2.0.3/core-common-2.0.3.aar
  4303255f152c59b954919bb471d14ee5fed2df783565dea8528b08083ba7342b
)
fetch_aar(
  play-services-tasks
  gms/play-services-tasks/18.0.2/play-services-tasks-18.0.2.aar
  03465cf53680da23d3d4a3995c0329b7f73b211d38791ecb36e591febb896664
)
fetch_aar(
  play-services-basement
  gms/play-services-basement/18.1.0/play-services-basement-18.1.0.aar
  03ba15f386cf260bde72fc4010fb89a820c47d51ce63bc09297eabe6cce09bdd
)

add_dex(
  bare_play_update_android_classes
  SOURCES
    android/UpdateActivity.java
    android/UpdateBridge.java
  INCLUDE_JARS
    ${android_jar}
    ${play_jars}
)

# `add_dex` takes those as what the phone has already: they go in the app as a
# file of their own.
find_d8(d8)
set(play_dex "${CMAKE_CURRENT_BINARY_DIR}/play")
file(MAKE_DIRECTORY "${play_dex}")
add_custom_command(
  OUTPUT "${play_dex}/classes.dex"
  COMMAND "${d8}" --release --min-api 33 --lib "${android_jar}" --output "${play_dex}" ${play_jars}
  DEPENDS ${play_jars}
  VERBATIM
)
add_custom_target(bare_play_update_android_library ALL DEPENDS "${play_dex}/classes.dex")

install(
  FILES
    $<TARGET_PROPERTY:bare_play_update_android_classes,DEX_FILE>
  DESTINATION ${target}/${_name}
)

install(
  FILES "${play_dex}/classes.dex"
  DESTINATION ${target}/${_name}
  RENAME bare_play_update_android_library.dex
)
